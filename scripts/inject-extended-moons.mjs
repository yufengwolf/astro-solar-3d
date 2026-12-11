/**
 * 把 generateMoons() 注入四个行星子系统（一次性脚本）。
 * 在 bodies 数组末尾加 `...generateMoons('<planet>')`，并更新 import。
 * 幂等：重复运行不会重复注入。
 */
import fs from 'node:fs';

const SYSTEMS = ['jupiter', 'saturn', 'uranus', 'neptune'];
for (const p of SYSTEMS) {
  const file = `src/systems/${p}.js`;
  let s = fs.readFileSync(file, 'utf8');
  // import
  if (!s.includes('extended-moons.js')) {
    s = s.replace("import { mk } from './mk.js';", "import { mk } from './mk.js';\nimport { generateMoons } from './extended-moons.js';");
  }
  // bodies 数组末尾注入（幂等）
  const marker = `    ...generateMoons('${p}'),`;
  if (!s.includes(marker)) {
    // 匹配 bodies 数组最后的 `    }),\n  ],\n};`
    const re = /(\n    \}\),\n  \],\n\};)\s*$/;
    if (!re.test(s)) { console.log(`MISS ${p}: 未找到 bodies 末尾`); continue; }
    s = s.replace(re, `\n    }),\n${marker}\n  ],\n};\n`);
  }
  fs.writeFileSync(file, s);
  console.log(`OK ${p}: 已注入 generateMoons`);
}
