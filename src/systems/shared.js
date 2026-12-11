import bg1 from '/images/1.jpg';
import bg2 from '/images/2.jpg';
import bg3 from '/images/3.jpg';
import bg4 from '/images/4.jpg';

/**
 * 星空立方体贴图（6 面顺序：+X, -X, +Y, -Y, +Z, -Z）
 * 各系统共用，Rollup 会打成共享 chunk，跨页面只下载一次。
 */
export const starfield = [bg3, bg1, bg2, bg2, bg4, bg2];

/**
 * 轨道俯视机位。刻意留 7° 左右倾角：正上方 (0,1,0) 与 OrbitControls 的 up
 * 平行，lookAt 会退化、拖动也会突然翻面；略偏一点仍是俯视，但交互稳定。
 * 各卫星系统的群组分视图用它把同群轨道摊成可辨认的同心环。
 */
export const TOP_VIEW = [0.05, 1, 0.12];
