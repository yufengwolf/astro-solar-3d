import { t, currentLang } from '../i18n.js';
import { mountUniverseNav, mountLadder } from '../nav.js';

// ---------- 作品侧栏清单（与 qr-art / img-cropper 保持一致） ----------
const SITES = [
  { id: 'yufeng', zh: '御风主页', en: 'Yufeng Home', url: 'https://yufeng-8x3.pages.dev/', type: 'internal',
    icon: '<path d="M4 10.5 12 4l8 6.5"></path><path d="M6 9.5V20h12V9.5"></path>' },
  { id: 'img-cropper', zh: '多平台配图裁剪', en: 'Image Cropper', url: 'https://img-cropper-1bm.pages.dev/', type: 'external',
    icon: '<rect x="3.5" y="5" width="17" height="14" rx="2"></rect><path d="M8 9h8M8 13h5"></path>' },
  { id: 'qr-art', zh: '艺术二维码生成器', en: 'Art QR Generator', url: 'https://qr-art.pages.dev/', type: 'external',
    icon: '<rect x="3" y="3" width="7" height="7" rx="1"></rect><rect x="14" y="3" width="7" height="7" rx="1"></rect><rect x="3" y="14" width="7" height="7" rx="1"></rect><path d="M14 14h3v3h-3zM20 14v2M14 20h2M19 19h2v2h-2z"></path>' },
  { id: 'raptorqr', zh: '二维码文件传输', en: 'QR File Transfer', url: 'https://raptorqr-9ve.pages.dev/', type: 'external',
    icon: '<rect x="3" y="3" width="7" height="7" rx="1"></rect><rect x="14" y="3" width="7" height="7" rx="1"></rect><rect x="3" y="14" width="7" height="7" rx="1"></rect><path d="M14 14h3v3h-3zM20 14v2M14 20h2M19 19h2v2h-2z"></path>' },
  { id: 'astro-blog', zh: '星野笔记', en: 'Starry Notes', url: 'https://astro-blog-eqt.pages.dev/', type: 'external',
    icon: '<circle cx="12" cy="12" r="7"></circle><path d="M12 2v4M12 18v4M4 12h4M16 12h4M5.5 5.5l2.8 2.8M15.7 15.7l2.8 2.8M18.5 5.5l-2.8 2.8M8.3 15.7l-2.8 2.8"></path>' },
  { id: 'astro-solar-3d', zh: '太阳系 3D 可视化', en: 'Solar System 3D', url: 'https://astro-solar-3d.pages.dev/', type: 'external', current: true,
    icon: '<circle cx="12" cy="12" r="4"></circle><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"></path>' },
];

/** 给跳转链接追加 lang 参数，让目标站继承当前语言。本仓库无主题切换，不传 theme。 */
function relayUrl(base) {
  const [url, ...hashParts] = String(base).split('#');
  const hash = hashParts.length ? '#' + hashParts.join('#') : '';
  const sep = url.indexOf('?') === -1 ? '?' : '&';
  return url + sep + 'lang=' + currentLang() + hash;
}

const RAIL_KEY = 'yf-rail-collapsed';

function syncCollapseLabel() {
  const btn = document.getElementById('railCollapse');
  if (!btn) return;
  const collapsed = document.body.classList.contains('rail-collapsed');
  const label = t(collapsed ? 'rail_expand' : 'rail_collapse');
  btn.setAttribute('aria-label', label);
  btn.setAttribute('aria-expanded', String(!collapsed));
  const span = btn.querySelector('.rail-collapse-text');
  if (span) span.textContent = label;
}

function renderRail() {
  const nav = document.getElementById('railNav');
  if (!nav) return;
  const extIcon = '<span class="rail-ext" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7"></path><path d="M8 7h9v9"></path></svg></span>';
  nav.innerHTML = SITES.map((s) => {
    const label = currentLang() === 'zh' ? s.zh : s.en;
    const icon = '<span class="rail-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + s.icon + '</svg></span>';
    if (s.current) {
      return '<span class="rail-item is-current" aria-current="page" title="' + label + '">' + icon +
        '<span class="rail-label">' + label + '</span><span class="rail-dot" aria-hidden="true"></span></span>';
    }
    return '<a class="rail-item" href="' + relayUrl(s.url) + '" data-base="' + s.url + '" title="' + label + '">' + icon +
      '<span class="rail-label">' + label + '</span>' + (s.type === 'external' ? extIcon : '') + '</a>';
  }).join('');

  const rail = document.getElementById('rail');
  if (rail) rail.setAttribute('aria-label', t('rail_aria'));
  syncCollapseLabel();
}

function setRailCollapsed(collapsed) {
  document.body.classList.toggle('rail-collapsed', collapsed);
  try { localStorage.setItem(RAIL_KEY, collapsed ? '1' : '0'); } catch { /* 忽略 */ }
  syncCollapseLabel();
}

function openRailDrawer() {
  document.body.classList.add('rail-open');
  const scrim = document.getElementById('railScrim');
  if (scrim) scrim.hidden = false;
}

function closeRailDrawer() {
  document.body.classList.remove('rail-open');
  const scrim = document.getElementById('railScrim');
  if (scrim) scrim.hidden = true;
}

// ---------- 启动 ----------
const boot = () => {
  mountUniverseNav();
  mountLadder();
  renderRail();

  // 左侧栏折叠状态（桌面端记忆）
  let railCollapsed = false;
  try { railCollapsed = localStorage.getItem(RAIL_KEY) === '1'; } catch { /* 忽略 */ }
  document.body.classList.toggle('rail-collapsed', railCollapsed);
  syncCollapseLabel();

  // 左侧栏：折叠 / 移动端抽屉
  document.getElementById('railCollapse').addEventListener('click', () => {
    setRailCollapsed(!document.body.classList.contains('rail-collapsed'));
  });
  document.getElementById('railOpen').addEventListener('click', openRailDrawer);
  document.getElementById('railScrim').addEventListener('click', closeRailDrawer);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeRailDrawer(); });
  document.getElementById('railNav').addEventListener('click', (e) => {
    if (e.target.closest('a.rail-item')) closeRailDrawer();
  });
  // 跨站链接点击时按当前语言重新拼接，避免参数过期
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-base]');
    if (a) a.href = relayUrl(a.dataset.base);
  });
};

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
