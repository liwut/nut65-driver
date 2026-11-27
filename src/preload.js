/**
 * 桌面版精简脚本（预加载）
 * 网页版里给玩家引流的东西（ICP 备案号、第三方查询、跳到屏幕修改网站等）在桌面端没用，直接隐藏。
 * 只动显示，不改任何功能逻辑。
 */
const HIDE_PATTERNS = [/ICP备/, /公安备案/, /第三方键盘支持查询/, /跳转到屏幕修改网站/];
const HIDE_BUTTON_PATTERNS = [/^HOME$/];

/**
 * 用一条 CSS 规则把备案号连同它的容器一起干掉。
 * 比 JS 改 style 稳：React 重绘出来的新节点也会被这条规则命中，不会闪。
 */
function injectCleanCss() {
  if (document.getElementById('nut-clean-style')) return;
  const st = document.createElement('style');
  st.id = 'nut-clean-style';
  st.textContent = [
    'a[href*="beian.miit.gov.cn"]{display:none !important}',
    'center:has(a[href*="beian.miit.gov.cn"]){display:none !important}',
  ].join('');
  (document.head || document.documentElement).appendChild(st);
}

function sweep() {
  injectCleanCss();
  const nodes = document.querySelectorAll('a, span, div, p, button, center, footer');
  nodes.forEach((el) => {
    // 只看"叶子"元素，避免把整个页面容器干掉
    if (el.children.length > 2) return;
    const text = (el.textContent || '').trim();
    if (!text || text.length > 40) return;
    const hit =
      HIDE_PATTERNS.some((re) => re.test(text)) || HIDE_BUTTON_PATTERNS.some((re) => re.test(text));
    if (!hit || el.style.display === 'none') return;
    el.style.display = 'none';
    // 备案号这类通常被包在一个 <center> 里，连父级一起收掉，免得 React 重绘又冒出来
    const p = el.parentElement;
    if (p && (p.tagName === 'CENTER' || p.tagName === 'FOOTER') && p.children.length <= 2) {
      p.style.display = 'none';
    }
  });
}

window.addEventListener('DOMContentLoaded', () => {
  sweep();
  // 界面是 SPA，切标签/设备轮询都会重绘，频率给高一点才不会闪出来
  setInterval(sweep, 400);
  addLightingButton();
});

/** 在 VIA 页面右下角挂一个「灯效」入口（灯效页自己不加） */
function addLightingButton() {
  if (location.pathname.indexOf('/lighting') === 0) return;
  if (document.getElementById('nut-lighting-entry')) return;

  const btn = document.createElement('div');
  btn.id = 'nut-lighting-entry';
  btn.textContent = '◐ 灯效';
  Object.assign(btn.style, {
    position: 'fixed',
    right: '18px',
    bottom: '18px',
    zIndex: 99999,
    padding: '9px 16px',
    borderRadius: '22px',
    background: '#e8c4b8',
    color: '#20201e',
    fontFamily: '"Microsoft YaHei", "Segoe UI", sans-serif',
    fontSize: '13px',
    fontWeight: '600',
    cursor: 'pointer',
    boxShadow: '0 6px 18px rgba(0,0,0,.45)',
    userSelect: 'none',
  });
  btn.title = '打开灯效控制（逐键上色）';
  btn.addEventListener('click', () => {
    location.href = '/lighting.html';
  });
  document.body.appendChild(btn);
}

