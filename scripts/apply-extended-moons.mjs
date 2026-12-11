/**
 * 一键应用扩展卫星：生成数据 → 注入子系统 → 校验。
 * 数据抓取完成后运行：node scripts/apply-extended-moons.mjs
 */
import { execFileSync } from 'node:child_process';
const run = (args) => execFileSync(process.execPath, args, { encoding: 'utf8', stdio: 'inherit' });

console.log('=== 1/3 生成 moons-extended.js ===');
run(['scripts/gen-extended-moons.mjs']);
console.log('=== 2/3 注入子系统 bodies ===');
run(['scripts/inject-extended-moons.mjs']);
console.log('=== 3/3 自检 ===');
run(['scripts/check-extended-moons.mjs']);
console.log('完成。接下来手动运行 npm run build 与浏览器验证。');
