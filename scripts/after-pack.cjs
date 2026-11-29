const fs = require('fs');
const path = require('path');

/**
 * Stamps the packaged Windows executable with our multi-resolution icon and
 * PE version metadata without invoking winCodeSign (avoids symlink issues when
 * Windows Developer Mode is disabled).
 */
module.exports = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') {
    return;
  }

  const exeName = `${context.packager.appInfo.productFilename}.exe`;
  const exePath = path.join(context.appOutDir, exeName);
  const iconPath = path.resolve(__dirname, '../build/icon.ico');

  if (!fs.existsSync(exePath)) {
    throw new Error(`afterPack: executable not found at ${exePath}`);
  }
  if (!fs.existsSync(iconPath)) {
    throw new Error(`afterPack: icon not found at ${iconPath}`);
  }

  const mod = await import('rcedit');
  const rcedit = mod.rcedit || mod.default;
  if (typeof rcedit !== 'function') {
    throw new Error('afterPack: unable to resolve rcedit function');
  }

  const version = context.packager.appInfo.version;
  await rcedit(exePath, {
    icon: iconPath,
    'file-version': version,
    'product-version': version,
    'version-string': {
      ProductName: 'SingAlong',
      FileDescription: 'SingAlong - Floating Lyrics Companion',
      CompanyName: 'SingAlong',
      InternalName: 'SingAlong',
      OriginalFilename: 'SingAlong.exe',
    },
  });

  console.log(`afterPack: patched icon and PE metadata on ${exePath}`);
};
