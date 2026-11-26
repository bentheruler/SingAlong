using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Windows.Foundation;
using Windows.Media.Control;
using Windows.Storage.Streams;

namespace FloatingLyrics.GsmtcBridge
{
    internal sealed class TrackedSession
    {
        public string RuntimeId;
        public GlobalSystemMediaTransportControlsSession Session;
        public TypedEventHandler<GlobalSystemMediaTransportControlsSession, MediaPropertiesChangedEventArgs> MediaHandler;
        public TypedEventHandler<GlobalSystemMediaTransportControlsSession, PlaybackInfoChangedEventArgs> PlaybackHandler;
        public TypedEventHandler<GlobalSystemMediaTransportControlsSession, TimelinePropertiesChangedEventArgs> TimelineHandler;
        public string LastArtworkTrackKey;
        public string LastArtworkId;
        public string LastArtworkDataUrl;
        public string LastEmittedArtworkId;
        public bool ForceEmitArtwork;
    }

    internal static class JsonWriter
    {
        public static string Escape(string value)
        {
            if (string.IsNullOrEmpty(value)) return "";
            var sb = new StringBuilder(value.Length + 8);
            for (int i = 0; i < value.Length; i++)
            {
                char ch = value[i];
                switch (ch)
                {
                    case '"': sb.Append("\\\""); break;
                    case '\\': sb.Append("\\\\"); break;
                    case '\b': sb.Append("\\b"); break;
                    case '\f': sb.Append("\\f"); break;
                    case '\n': sb.Append("\\n"); break;
                    case '\r': sb.Append("\\r"); break;
                    case '\t': sb.Append("\\t"); break;
                    default:
                        if (ch < 0x20)
                        {
                            sb.AppendFormat(CultureInfo.InvariantCulture, "\\u{0:x4}", (int)ch);
                        }
                        else
                        {
                            sb.Append(ch);
                        }
                        break;
                }
            }
            return sb.ToString();
        }

        public static string Str(string value)
        {
            return value == null ? "null" : "\"" + Escape(value) + "\"";
        }
    }

    internal static class Program
    {
        private static readonly object SyncLock = new object();
        private static readonly object OutputLock = new object();
        private static readonly Dictionary<GlobalSystemMediaTransportControlsSession, TrackedSession> Tracked =
            new Dictionary<GlobalSystemMediaTransportControlsSession, TrackedSession>();
        private static readonly Dictionary<string, int> AumidCounts = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);

        private static GlobalSystemMediaTransportControlsSessionManager _manager;
        private static TypedEventHandler<GlobalSystemMediaTransportControlsSessionManager, SessionsChangedEventArgs> _sessionsChangedHandler;
        private static TypedEventHandler<GlobalSystemMediaTransportControlsSessionManager, CurrentSessionChangedEventArgs> _currentSessionChangedHandler;
        private static Timer _debounceTimer;
        private static bool _emitInFlight;
        private static bool _emitPending;
        private static volatile bool _shuttingDown;
        private static readonly ManualResetEventSlim ExitEvent = new ManualResetEventSlim(false);
        private static int _nextOrdinal = 1;

        [MTAThread]
        private static int Main(string[] args)
        {
            Console.OutputEncoding = new UTF8Encoding(false);
            Console.InputEncoding = new UTF8Encoding(false);

            try
            {
                InitializeAsync().GetAwaiter().GetResult();
            }
            catch (Exception ex)
            {
                EmitError("init_failed", ex.Message);
                return 1;
            }

            var stdinThread = new Thread(ReadCommandsLoop)
            {
                IsBackground = true,
                Name = "GsmtcStdinReader"
            };
            stdinThread.Start();

            ExitEvent.Wait();
            Cleanup();
            return 0;
        }

        private static Task<T> AwaitWinRtAsync<T>(IAsyncOperation<T> operation)
        {
            var tcs = new TaskCompletionSource<T>();
            operation.Completed = delegate(IAsyncOperation<T> asyncInfo, AsyncStatus status)
            {
                try
                {
                    if (status == AsyncStatus.Completed)
                    {
                        tcs.TrySetResult(asyncInfo.GetResults());
                    }
                    else if (status == AsyncStatus.Canceled)
                    {
                        tcs.TrySetCanceled();
                    }
                    else
                    {
                        var err = asyncInfo.ErrorCode;
                        tcs.TrySetException(err != null ? err : new Exception("WinRT async operation failed."));
                    }
                }
                catch (Exception ex)
                {
                    tcs.TrySetException(ex);
                }
            };
            return tcs.Task;
        }

        private static async Task InitializeAsync()
        {
            _debounceTimer = new Timer(delegate { TriggerEmit(); }, null, Timeout.Infinite, Timeout.Infinite);

            _manager = await AwaitWinRtAsync(GlobalSystemMediaTransportControlsSessionManager.RequestAsync()).ConfigureAwait(false);
            if (_manager == null)
            {
                throw new InvalidOperationException("Windows GSMTC session manager returned null.");
            }

            _sessionsChangedHandler = delegate(GlobalSystemMediaTransportControlsSessionManager s, SessionsChangedEventArgs e)
            {
                SyncSessionSubscriptions();
                ScheduleSnapshot();
            };
            _currentSessionChangedHandler = delegate(GlobalSystemMediaTransportControlsSessionManager s, CurrentSessionChangedEventArgs e)
            {
                ScheduleSnapshot();
            };

            _manager.SessionsChanged += _sessionsChangedHandler;
            _manager.CurrentSessionChanged += _currentSessionChangedHandler;

            SyncSessionSubscriptions();
            EmitLine("{\"type\":\"ready\",\"version\":1}");
            await EmitSnapshotAsync().ConfigureAwait(false);
        }

        private static string ExtractJsonString(string json, string key)
        {
            var m = Regex.Match(json, "\"" + Regex.Escape(key) + "\"\\s*:\\s*\"((?:\\\\.|[^\"])*)\"");
            if (!m.Success) return null;
            return Regex.Unescape(m.Groups[1].Value);
        }

        private static long? ExtractJsonLong(string json, string key)
        {
            var m = Regex.Match(json, "\"" + Regex.Escape(key) + "\"\\s*:\\s*(-?\\d+)");
            if (!m.Success) return null;
            long val;
            return long.TryParse(m.Groups[1].Value, NumberStyles.Integer, CultureInfo.InvariantCulture, out val)
                ? (long?)val
                : null;
        }

        private static void ReadCommandsLoop()
        {
            try
            {
                string line;
                while (!_shuttingDown && (line = Console.In.ReadLine()) != null)
                {
                    var trimmed = line.Trim();
                    if (trimmed.Length == 0) continue;

                    string cmdType = ExtractJsonString(trimmed, "type") ?? "";

                    if (string.Equals(cmdType, "shutdown", StringComparison.OrdinalIgnoreCase))
                    {
                        _shuttingDown = true;
                        ExitEvent.Set();
                        return;
                    }

                    if (string.Equals(cmdType, "refresh", StringComparison.OrdinalIgnoreCase))
                    {
                        lock (SyncLock)
                        {
                            foreach (var entry in Tracked.Values)
                            {
                                entry.ForceEmitArtwork = true;
                            }
                        }
                        SyncSessionSubscriptions();
                        ScheduleSnapshot(0);
                        continue;
                    }

                    if (string.Equals(cmdType, "control", StringComparison.OrdinalIgnoreCase))
                    {
                        string action = ExtractJsonString(trimmed, "action") ?? "";
                        string sessionId = ExtractJsonString(trimmed, "sessionId");
                        long? positionMs = ExtractJsonLong(trimmed, "positionMs");
                        Task.Run(async delegate
                        {
                            await HandleControlCommandAsync(action, sessionId, positionMs).ConfigureAwait(false);
                        });
                    }
                }
            }
            catch
            {
                // Parent closed pipe
            }
            finally
            {
                _shuttingDown = true;
                ExitEvent.Set();
            }
        }

        private static GlobalSystemMediaTransportControlsSession FindTargetSession(string sessionId)
        {
            lock (SyncLock)
            {
                if (!string.IsNullOrEmpty(sessionId))
                {
                    foreach (var entry in Tracked.Values)
                    {
                        if (string.Equals(entry.RuntimeId, sessionId, StringComparison.Ordinal))
                        {
                            return entry.Session;
                        }
                    }
                }
            }

            if (_manager != null)
            {
                try
                {
                    var current = _manager.GetCurrentSession();
                    if (current != null) return current;
                }
                catch { }
            }

            lock (SyncLock)
            {
                foreach (var entry in Tracked.Values)
                {
                    return entry.Session;
                }
            }

            return null;
        }

        private static async Task HandleControlCommandAsync(string action, string sessionId, long? positionMs)
        {
            if (_shuttingDown || string.IsNullOrEmpty(action)) return;

            var session = FindTargetSession(sessionId);
            if (session == null) return;

            try
            {
                string lower = action.ToLowerInvariant();
                if (lower == "play-pause")
                {
                    bool ok = false;
                    try
                    {
                        ok = await AwaitWinRtAsync(session.TryTogglePlayPauseAsync()).ConfigureAwait(false);
                    }
                    catch { }

                    if (!ok)
                    {
                        var info = session.GetPlaybackInfo();
                        if (info != null && info.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing)
                        {
                            await AwaitWinRtAsync(session.TryPauseAsync()).ConfigureAwait(false);
                        }
                        else
                        {
                            await AwaitWinRtAsync(session.TryPlayAsync()).ConfigureAwait(false);
                        }
                    }
                }
                else if (lower == "play")
                {
                    await AwaitWinRtAsync(session.TryPlayAsync()).ConfigureAwait(false);
                }
                else if (lower == "pause")
                {
                    await AwaitWinRtAsync(session.TryPauseAsync()).ConfigureAwait(false);
                }
                else if (lower == "next")
                {
                    await AwaitWinRtAsync(session.TrySkipNextAsync()).ConfigureAwait(false);
                }
                else if (lower == "previous")
                {
                    await AwaitWinRtAsync(session.TrySkipPreviousAsync()).ConfigureAwait(false);
                }
                else if (lower == "seek" && positionMs.HasValue)
                {
                    long clampedMs = Math.Max(0, positionMs.Value);
                    long startOffsetMs = 0;
                    try
                    {
                        var timeline = session.GetTimelineProperties();
                        if (timeline != null)
                        {
                            startOffsetMs = (long)timeline.StartTime.TotalMilliseconds;
                        }
                    }
                    catch { }

                    long targetTicks = (startOffsetMs + clampedMs) * 10000L;
                    await AwaitWinRtAsync(session.TryChangePlaybackPositionAsync(targetTicks)).ConfigureAwait(false);
                }

                ScheduleSnapshot(60);
            }
            catch
            {
                // Ignore transient COM exceptions if player rejected or closed mid-command
                ScheduleSnapshot(80);
            }
        }

        private static void SyncSessionSubscriptions()
        {
            if (_shuttingDown || _manager == null) return;

            IReadOnlyList<GlobalSystemMediaTransportControlsSession> currentSessions;
            try
            {
                currentSessions = _manager.GetSessions();
            }
            catch
            {
                return;
            }

            lock (SyncLock)
            {
                var aliveSet = new HashSet<GlobalSystemMediaTransportControlsSession>(currentSessions);
                var toRemove = new List<GlobalSystemMediaTransportControlsSession>();

                foreach (var kvp in Tracked)
                {
                    if (!aliveSet.Contains(kvp.Key))
                    {
                        toRemove.Add(kvp.Key);
                    }
                }

                foreach (var dead in toRemove)
                {
                    DetachSession(Tracked[dead]);
                    Tracked.Remove(dead);
                }

                for (int i = 0; i < currentSessions.Count; i++)
                {
                    var session = currentSessions[i];
                    if (session == null || Tracked.ContainsKey(session)) continue;

                    string aumid = "";
                    try { aumid = session.SourceAppUserModelId ?? ""; } catch { }

                    int count;
                    AumidCounts.TryGetValue(aumid, out count);
                    count++;
                    AumidCounts[aumid] = count;

                    string runtimeId = string.IsNullOrEmpty(aumid)
                        ? "unknown#" + (_nextOrdinal++)
                        : (count == 1 ? aumid : aumid + "#" + (_nextOrdinal++));

                    var entry = new TrackedSession
                    {
                        RuntimeId = runtimeId,
                        Session = session,
                        MediaHandler = delegate { ScheduleSnapshot(); },
                        PlaybackHandler = delegate { ScheduleSnapshot(); },
                        TimelineHandler = delegate { ScheduleSnapshot(); }
                    };

                    try
                    {
                        session.MediaPropertiesChanged += entry.MediaHandler;
                        session.PlaybackInfoChanged += entry.PlaybackHandler;
                        session.TimelinePropertiesChanged += entry.TimelineHandler;
                    }
                    catch
                    {
                        // Ignore subscription race if session just closed
                    }

                    Tracked[session] = entry;
                }
            }
        }

        private static void DetachSession(TrackedSession entry)
        {
            try { entry.Session.MediaPropertiesChanged -= entry.MediaHandler; } catch { }
            try { entry.Session.PlaybackInfoChanged -= entry.PlaybackHandler; } catch { }
            try { entry.Session.TimelinePropertiesChanged -= entry.TimelineHandler; } catch { }
        }

        private static void ScheduleSnapshot(int delayMs = 40)
        {
            if (_shuttingDown || _debounceTimer == null) return;
            try
            {
                _debounceTimer.Change(delayMs, Timeout.Infinite);
            }
            catch
            {
                // Timer disposed
            }
        }

        private static void TriggerEmit()
        {
            if (_shuttingDown) return;
            Task.Run(async delegate { await EmitSnapshotAsync().ConfigureAwait(false); });
        }

        private static async Task EmitSnapshotAsync()
        {
            lock (SyncLock)
            {
                if (_emitInFlight)
                {
                    _emitPending = true;
                    return;
                }
                _emitInFlight = true;
            }

            try
            {
                do
                {
                    lock (SyncLock)
                    {
                        _emitPending = false;
                    }

                    if (_shuttingDown || _manager == null) break;

                    SyncSessionSubscriptions();

                    GlobalSystemMediaTransportControlsSession currentSession = null;
                    try { currentSession = _manager.GetCurrentSession(); } catch { }

                    List<TrackedSession> snapshotTargets;
                    string currentRuntimeId = null;

                    lock (SyncLock)
                    {
                        snapshotTargets = new List<TrackedSession>(Tracked.Values);
                        if (currentSession != null && Tracked.ContainsKey(currentSession))
                        {
                            currentRuntimeId = Tracked[currentSession].RuntimeId;
                        }
                    }

                    var sb = new StringBuilder(1024);
                    long nowMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                    sb.Append("{\"type\":\"snapshot\",\"timestampMs\":");
                    sb.Append(nowMs.ToString(CultureInfo.InvariantCulture));
                    sb.Append(",\"currentSessionId\":");
                    sb.Append(JsonWriter.Str(currentRuntimeId));
                    sb.Append(",\"sessions\":[");

                    bool first = true;
                    for (int i = 0; i < snapshotTargets.Count; i++)
                    {
                        var target = snapshotTargets[i];
                        string sessionJson = await ReadSessionJsonAsync(target, target.Session == currentSession).ConfigureAwait(false);
                        if (sessionJson == null) continue;

                        if (!first) sb.Append(',');
                        sb.Append(sessionJson);
                        first = false;
                    }

                    sb.Append("]}");
                    EmitLine(sb.ToString());
                }
                while (IsEmitPending() && !_shuttingDown);
            }
            catch (Exception ex)
            {
                EmitError("snapshot_failed", ex.Message);
            }
            finally
            {
                lock (SyncLock)
                {
                    _emitInFlight = false;
                }
            }
        }

        private static bool IsEmitPending()
        {
            lock (SyncLock)
            {
                return _emitPending;
            }
        }

        private static async Task<string> ReadSessionJsonAsync(TrackedSession tracked, bool isSystemCurrent)
        {
            var session = tracked.Session;
            string sourceAppId = "";
            try
            {
                sourceAppId = session.SourceAppUserModelId ?? "";
            }
            catch
            {
                return null;
            }

            string playbackStatus = "unknown";
            string playbackType = "unknown";
            bool canPlayPause = true;
            bool canNext = true;
            bool canPrevious = true;
            bool canSeek = false;
            try
            {
                var info = session.GetPlaybackInfo();
                if (info != null)
                {
                    playbackStatus = MapPlaybackStatus(info.PlaybackStatus);
                    if (info.PlaybackType.HasValue)
                    {
                        playbackType = info.PlaybackType.Value.ToString().ToLowerInvariant();
                    }
                    if (info.Controls != null)
                    {
                        canPlayPause =
                            info.Controls.IsPlayPauseToggleEnabled ||
                            info.Controls.IsPlayEnabled ||
                            info.Controls.IsPauseEnabled;
                        canNext = info.Controls.IsNextEnabled;
                        canPrevious = info.Controls.IsPreviousEnabled;
                        canSeek = info.Controls.IsPlaybackPositionEnabled;
                    }
                }
            }
            catch
            {
                // Session might have closed
            }

            long positionMs = 0;
            long durationMs = 0;
            long? lastUpdatedTimeMs = null;
            try
            {
                var timeline = session.GetTimelineProperties();
                if (timeline != null)
                {
                    long startMs = (long)timeline.StartTime.TotalMilliseconds;
                    long endMs = (long)timeline.EndTime.TotalMilliseconds;
                    long posMs = (long)timeline.Position.TotalMilliseconds;
                    durationMs = Math.Max(0, endMs - startMs);
                    positionMs = Math.Max(0, posMs - startMs);
                    if (timeline.LastUpdatedTime.Year >= 2000)
                    {
                        lastUpdatedTimeMs = timeline.LastUpdatedTime.ToUnixTimeMilliseconds();
                    }
                }
            }
            catch
            {
                // Timeline optional
            }

            string title = "";
            string artist = "";
            string albumTitle = "";
            string albumArtist = "";
            string subtitle = "";
            int trackNumber = 0;
            IRandomAccessStreamReference thumbnailRef = null;

            try
            {
                var propsTask = AwaitWinRtAsync(session.TryGetMediaPropertiesAsync());
                var completed = await Task.WhenAny(propsTask, Task.Delay(2000)).ConfigureAwait(false);
                if (completed == propsTask && !propsTask.IsFaulted && !propsTask.IsCanceled)
                {
                    var props = propsTask.Result;
                    if (props != null)
                    {
                        title = props.Title ?? "";
                        artist = props.Artist ?? "";
                        albumTitle = props.AlbumTitle ?? "";
                        albumArtist = props.AlbumArtist ?? "";
                        subtitle = props.Subtitle ?? "";
                        trackNumber = props.TrackNumber;
                        thumbnailRef = props.Thumbnail;
                        if (playbackType == "unknown" && props.PlaybackType.HasValue)
                        {
                            playbackType = props.PlaybackType.Value.ToString().ToLowerInvariant();
                        }
                    }
                }
            }
            catch
            {
                // Ignore transient WinRT COM property errors
            }

            string artworkTrackKey = title + "\u0001" + artist + "\u0001" + albumTitle;
            if (thumbnailRef != null)
            {
                if (!string.Equals(tracked.LastArtworkTrackKey, artworkTrackKey, StringComparison.Ordinal) ||
                    string.IsNullOrEmpty(tracked.LastArtworkId))
                {
                    var art = await ReadThumbnailAsync(thumbnailRef).ConfigureAwait(false);
                    tracked.LastArtworkTrackKey = artworkTrackKey;
                    if (art != null)
                    {
                        tracked.LastArtworkId = art.Item1;
                        tracked.LastArtworkDataUrl = art.Item2;
                    }
                    else
                    {
                        tracked.LastArtworkId = null;
                        tracked.LastArtworkDataUrl = null;
                    }
                }
            }
            else if (!string.Equals(tracked.LastArtworkTrackKey, artworkTrackKey, StringComparison.Ordinal))
            {
                tracked.LastArtworkTrackKey = artworkTrackKey;
                tracked.LastArtworkId = null;
                tracked.LastArtworkDataUrl = null;
            }

            bool emitArtworkData = false;
            if (!string.IsNullOrEmpty(tracked.LastArtworkId) && !string.IsNullOrEmpty(tracked.LastArtworkDataUrl))
            {
                if (!string.Equals(tracked.LastEmittedArtworkId, tracked.LastArtworkId, StringComparison.Ordinal) ||
                    tracked.ForceEmitArtwork)
                {
                    emitArtworkData = true;
                    tracked.LastEmittedArtworkId = tracked.LastArtworkId;
                }
            }
            else
            {
                tracked.LastEmittedArtworkId = null;
            }
            tracked.ForceEmitArtwork = false;

            var sb = new StringBuilder(512);
            sb.Append('{');
            sb.Append("\"sessionId\":").Append(JsonWriter.Str(tracked.RuntimeId));
            sb.Append(",\"sourceAppId\":").Append(JsonWriter.Str(sourceAppId));
            sb.Append(",\"isSystemCurrent\":").Append(isSystemCurrent ? "true" : "false");
            sb.Append(",\"playbackStatus\":").Append(JsonWriter.Str(playbackStatus));
            sb.Append(",\"playbackType\":").Append(JsonWriter.Str(playbackType));
            sb.Append(",\"capabilities\":{");
            sb.Append("\"canPlayPause\":").Append(canPlayPause ? "true" : "false");
            sb.Append(",\"canNext\":").Append(canNext ? "true" : "false");
            sb.Append(",\"canPrevious\":").Append(canPrevious ? "true" : "false");
            sb.Append(",\"canSeek\":").Append(canSeek ? "true" : "false");
            sb.Append('}');
            sb.Append(",\"title\":").Append(JsonWriter.Str(title));
            sb.Append(",\"artist\":").Append(JsonWriter.Str(artist));
            sb.Append(",\"albumTitle\":").Append(JsonWriter.Str(albumTitle));
            sb.Append(",\"albumArtist\":").Append(JsonWriter.Str(albumArtist));
            sb.Append(",\"subtitle\":").Append(JsonWriter.Str(subtitle));
            sb.Append(",\"trackNumber\":").Append(trackNumber.ToString(CultureInfo.InvariantCulture));
            sb.Append(",\"positionMs\":").Append(positionMs.ToString(CultureInfo.InvariantCulture));
            sb.Append(",\"durationMs\":").Append(durationMs.ToString(CultureInfo.InvariantCulture));
            sb.Append(",\"lastUpdatedTimeMs\":").Append(lastUpdatedTimeMs.HasValue
                ? lastUpdatedTimeMs.Value.ToString(CultureInfo.InvariantCulture)
                : "null");
            sb.Append(",\"artworkId\":").Append(JsonWriter.Str(tracked.LastArtworkId));
            if (emitArtworkData)
            {
                sb.Append(",\"artworkDataUrl\":").Append(JsonWriter.Str(tracked.LastArtworkDataUrl));
            }
            sb.Append('}');
            return sb.ToString();
        }

        private static async Task<Tuple<string, string>> ReadThumbnailAsync(IRandomAccessStreamReference thumbRef)
        {
            if (thumbRef == null) return null;
            try
            {
                var openTask = AwaitWinRtAsync(thumbRef.OpenReadAsync());
                var completed = await Task.WhenAny(openTask, Task.Delay(1500)).ConfigureAwait(false);
                if (completed != openTask || openTask.IsFaulted || openTask.IsCanceled) return null;

                using (var stream = openTask.Result)
                {
                    if (stream == null) return null;
                    ulong rawSize = stream.Size;
                    if (rawSize == 0 || rawSize > 8 * 1024 * 1024) return null;

                    uint byteCount = (uint)rawSize;
                    byte[] rawBytes = new byte[byteCount];
                    using (var inputStream = stream.GetInputStreamAt(0))
                    using (var reader = new DataReader(inputStream))
                    {
                        var loadTask = AwaitWinRtAsync(reader.LoadAsync(byteCount));
                        var loadDone = await Task.WhenAny(loadTask, Task.Delay(1500)).ConfigureAwait(false);
                        if (loadDone != loadTask || loadTask.IsFaulted || loadTask.IsCanceled) return null;
                        uint loaded = loadTask.Result;
                        if (loaded == 0) return null;
                        if (loaded < byteCount)
                        {
                            rawBytes = new byte[loaded];
                        }
                        reader.ReadBytes(rawBytes);
                    }

                    string contentType = "";
                    try { contentType = stream.ContentType ?? ""; } catch { }
                    return EncodeArtwork(rawBytes, contentType);
                }
            }
            catch
            {
                return null;
            }
        }

        private static Tuple<string, string> EncodeArtwork(byte[] rawBytes, string contentType)
        {
            byte[] finalBytes = null;
            string mime = "image/jpeg";

            try
            {
                using (var ms = new MemoryStream(rawBytes))
                using (var srcImage = Image.FromStream(ms))
                {
                    int srcW = srcImage.Width;
                    int srcH = srcImage.Height;
                    if (srcW > 0 && srcH > 0)
                    {
                        const int maxDim = 320;
                        int dstW = srcW;
                        int dstH = srcH;
                        if (srcW > maxDim || srcH > maxDim)
                        {
                            if (srcW >= srcH)
                            {
                                dstW = maxDim;
                                dstH = Math.Max(1, (int)Math.Round(srcH * ((double)maxDim / srcW)));
                            }
                            else
                            {
                                dstH = maxDim;
                                dstW = Math.Max(1, (int)Math.Round(srcW * ((double)maxDim / srcH)));
                            }
                        }

                        using (var bmp = new Bitmap(dstW, dstH, PixelFormat.Format24bppRgb))
                        {
                            using (var g = Graphics.FromImage(bmp))
                            {
                                g.Clear(Color.Black);
                                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                                g.SmoothingMode = SmoothingMode.HighQuality;
                                g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                                g.DrawImage(srcImage, 0, 0, dstW, dstH);
                            }

                            var jpegCodec = GetJpegEncoder();
                            using (var outMs = new MemoryStream())
                            {
                                if (jpegCodec != null)
                                {
                                    using (var encParams = new EncoderParameters(1))
                                    {
                                        encParams.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 84L);
                                        bmp.Save(outMs, jpegCodec, encParams);
                                    }
                                }
                                else
                                {
                                    bmp.Save(outMs, ImageFormat.Jpeg);
                                }
                                finalBytes = outMs.ToArray();
                            }
                        }
                    }
                }
            }
            catch
            {
                finalBytes = null;
            }

            if (finalBytes == null || finalBytes.Length == 0)
            {
                if (rawBytes.Length > 1024 * 1024) return null;
                finalBytes = rawBytes;
                mime = !string.IsNullOrEmpty(contentType) && contentType.StartsWith("image/", StringComparison.OrdinalIgnoreCase)
                    ? contentType
                    : "image/png";
            }

            string artworkId;
            using (var sha = SHA256.Create())
            {
                byte[] hash = sha.ComputeHash(finalBytes);
                var hex = new StringBuilder(24);
                for (int i = 0; i < 12 && i < hash.Length; i++)
                {
                    hex.Append(hash[i].ToString("x2", CultureInfo.InvariantCulture));
                }
                artworkId = hex.ToString();
            }

            string dataUrl = "data:" + mime + ";base64," + Convert.ToBase64String(finalBytes);
            return Tuple.Create(artworkId, dataUrl);
        }

        private static ImageCodecInfo GetJpegEncoder()
        {
            var codecs = ImageCodecInfo.GetImageEncoders();
            for (int i = 0; i < codecs.Length; i++)
            {
                if (codecs[i].FormatID == ImageFormat.Jpeg.Guid)
                {
                    return codecs[i];
                }
            }
            return null;
        }

        private static string MapPlaybackStatus(GlobalSystemMediaTransportControlsSessionPlaybackStatus status)
        {
            switch (status)
            {
                case GlobalSystemMediaTransportControlsSessionPlaybackStatus.Closed: return "closed";
                case GlobalSystemMediaTransportControlsSessionPlaybackStatus.Opened: return "opened";
                case GlobalSystemMediaTransportControlsSessionPlaybackStatus.Changing: return "changing";
                case GlobalSystemMediaTransportControlsSessionPlaybackStatus.Stopped: return "stopped";
                case GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing: return "playing";
                case GlobalSystemMediaTransportControlsSessionPlaybackStatus.Paused: return "paused";
                default: return "unknown";
            }
        }

        private static void EmitError(string code, string message)
        {
            EmitLine("{\"type\":\"error\",\"code\":" + JsonWriter.Str(code) + ",\"message\":" + JsonWriter.Str(message) + "}");
        }

        private static void EmitLine(string jsonLine)
        {
            lock (OutputLock)
            {
                Console.Out.WriteLine(jsonLine);
                Console.Out.Flush();
            }
        }

        private static void Cleanup()
        {
            if (_debounceTimer != null)
            {
                try { _debounceTimer.Dispose(); } catch { }
            }
            if (_manager != null)
            {
                if (_sessionsChangedHandler != null)
                {
                    try { _manager.SessionsChanged -= _sessionsChangedHandler; } catch { }
                }
                if (_currentSessionChangedHandler != null)
                {
                    try { _manager.CurrentSessionChanged -= _currentSessionChangedHandler; } catch { }
                }
            }
            lock (SyncLock)
            {
                foreach (var entry in Tracked.Values)
                {
                    DetachSession(entry);
                }
                Tracked.Clear();
            }
        }
    }
}
