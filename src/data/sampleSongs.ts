import { SongWithLyrics } from '../types/lyrics';
import { parseLrc } from '../utils/lrcParser';

function svgCover(c1: string, c2: string, c3: string, accent: string, label: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${c1}"/><stop offset="55%" stop-color="${c2}"/><stop offset="100%" stop-color="${c3}"/></linearGradient><radialGradient id="r" cx="0.72" cy="0.28" r="0.6"><stop offset="0%" stop-color="${accent}" stop-opacity="0.75"/><stop offset="100%" stop-color="${accent}" stop-opacity="0"/></radialGradient></defs><rect width="320" height="320" fill="url(#g)"/><rect width="320" height="320" fill="url(#r)"/><circle cx="160" cy="155" r="76" fill="none" stroke="rgba(255,255,255,0.18)" stroke-width="2"/><circle cx="160" cy="155" r="46" fill="rgba(255,255,255,0.08)"/><text x="24" y="290" fill="rgba(255,255,255,0.72)" font-family="sans-serif" font-size="18" font-weight="600">${label}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export const SAMPLE_SONGS: SongWithLyrics[] = [
  {
    meta: {
      id: 'midnight-city',
      title: 'Midnight City',
      artist: 'M83',
      album: "Hurry Up, We're Dreaming",
      durationMs: 243000,
      artworkId: 'sample-midnight-city',
      artworkDataUrl: svgCover('#16133a', '#3a226a', '#0c1024', '#ff5da2', 'MIDNIGHT CITY'),
    },
    lyrics: parseLrc(`
[00:00.00] (Synth Intro)
[00:04.20] Waiting in a car
[00:08.00] Waiting for a ride in the dark
[00:11.80] The night city grows
[00:15.60] Look and see her eyes, they glow
[00:19.40] Waiting in a car
[00:23.20] Waiting for a ride in the dark
[00:27.00] The night city grows
[00:30.80] Look and see her eyes, they glow
[00:34.60] The city is my church
[00:38.50] It wraps me in the blinding twilight
[00:42.40] Waiting in a car
[00:46.20] Waiting for the right time
[00:50.00] The city is my church
[00:53.90] It wraps me in the blinding twilight
[00:57.80] Waiting in a car
[01:01.60] Waiting for the right time
[01:06.00] (Instrumental Break & Saxophone Solo)
[01:28.50] Waiting in a car
[01:32.30] Waiting for a ride in the dark
[01:36.10] The night city grows
[01:39.90] Look and see her eyes, they glow
    `),
  },
  {
    meta: {
      id: 'clocks',
      title: 'Clocks',
      artist: 'Coldplay',
      album: 'A Rush of Blood to the Head',
      durationMs: 307000,
      artworkId: 'sample-clocks',
      artworkDataUrl: svgCover('#0f233c', '#1c446e', '#0a121f', '#64c2ff', 'CLOCKS'),
    },
    lyrics: parseLrc(`
[00:00.00] (Piano Arpeggio Intro)
[00:05.00] Lights go out and I can't be saved
[00:09.80] Tides that I tried to swim against
[00:15.10] Have brought me down upon my knees
[00:20.40] Oh, I beg, I beg and plead, singing
[00:25.80] Come out of things unsaid
[00:31.00] Shoot an apple off my head and a
[00:36.40] Trouble that can't be named
[00:41.70] A tiger's waiting to be tamed, singing
[00:47.00] You are, you are
[00:57.70] Confusion that never stops
[01:02.90] Closing walls and ticking clocks
[01:08.20] Gonna come back and take you home
[01:13.50] I could not stop that you now know, singing
[01:19.00] Come out upon my seas
[01:24.20] Cursed missed opportunities, am I
[01:29.50] A part of the cure
[01:34.80] Or am I part of the disease? Singing
[01:40.00] You are, you are
    `),
  },
  {
    meta: {
      id: 'dreams',
      title: 'Dreams',
      artist: 'Fleetwood Mac',
      album: 'Rumours',
      durationMs: 257000,
      artworkId: 'sample-dreams',
      artworkDataUrl: svgCover('#2c1f1a', '#6b4531', '#181415', '#f2b872', 'RUMOURS'),
    },
    lyrics: parseLrc(`
[00:00.00] (Drum & Bass Groove)
[00:04.00] Now here you go again, you say you want your freedom
[00:11.50] Well, who am I to keep you down?
[00:19.00] It's only right that you should play the way you feel it
[00:26.50] But listen carefully to the sound of your loneliness
[00:34.00] Like a heartbeat drives you mad
[00:39.20] In the stillness of remembering what you had
[00:44.80] And what you lost, and what you had, and what you lost
[00:53.50] Thunder only happens when it's raining
[01:01.00] Players only love you when they're playing
[01:08.50] Say women, they will come and they will go
[01:16.00] When the rain washes you clean, you'll know
[01:22.80] You'll know
    `),
  },
];
