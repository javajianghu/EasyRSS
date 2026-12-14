import { execSync } from 'node:child_process';
import path from 'node:path';

/** electron-builder afterPack：对 .app 做 ad-hoc 签名（无开发者证书时的本机分发方案）。 */
export default async function adhocSign(context) {
  if (context.electronPlatformName !== 'darwin') return;
  const appName = context.packager.appInfo.productFilename;
  const appPath = path.join(context.appOutDir, `${appName}.app`);
  try {
    execSync(`codesign --force --deep --sign - "${appPath}"`, { stdio: 'inherit' });
    console.log(`[easyrss] 已 ad-hoc 签名: ${appPath}`);
  } catch (e) {
    console.warn('[easyrss] ad-hoc 签名失败（不影响构建产物）:', e.message);
  }
}