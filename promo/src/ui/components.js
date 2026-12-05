// 演示内容全部来自 demo/demo-content.md（虚构作业）。视频素材和四张图共用这些组件。
const fi = (w) => `<span class="fi">${w}</span>`;
export const C = {
  user: (img = 'homework.png') => `<div class="user"><img src="${img}"><div class="b">这是孩子今天的数学作业，老师批改了，帮我看看错在哪、今晚怎么讲。</div></div>`,
  intro: () => `<div class="ai">这是 5 年级的应用题作业。<mark>计算能力没问题</mark>，3 处错里有 2 处是<mark>读不懂芬兰语题干</mark>。</div>`,
  table: () => `<div class="tbl">
    <div class="h"><span>题</span><span>孩子写的 → 应该是 · 错因</span></div>
    <div class="r" data-row="r1"><div class="n">第 1 题</div><div class="c"><div class="eq"><s>24 + 9 = 33</s><i>→</i><u>24 − 9 = 15</u></div><div class="why"><span class="chip read">读不懂题</span>${fi('jäljellä')} 是“剩下”，应该用减法</div></div></div>
    <div class="r" data-row="r3"><div class="n">第 3 题</div><div class="c"><div class="eq"><s>15 · 5</s><i>→</i><u>15 · 7 = 105</u></div><div class="why"><span class="chip read">读不懂题</span>${fi('viikossa')} 是“一周里”，一周 7 天</div></div></div>
    <div class="r" data-row="r4"><div class="n">第 4 题</div><div class="c"><div class="eq"><s>4/12</s><i>→</i><u>7/8</u></div><div class="why"><span class="chip calc">通分</span>分母直接相加了，要先通分</div></div></div>
    <div class="f" data-row="rf">其余 2 题都对 ✓</div>
  </div>`,
  tonight: () => `<div class="card">
    <div class="hd" data-row="hd"><span>🌙 今日辅导卡 · 5 分钟</span></div>
    <div class="row" data-row="praise"><div class="e">⭐</div><div class="t"><span class="k">值得夸的一点：</span>第 2 题 42 · 3 = 126 完全对，${fi('yhteensä')}（一共）他读懂了</div></div>
    <div class="row" data-row="dinner"><div class="e">🍚</div><div class="t"><span class="k">饭桌 30 秒：</span>问“${fi('jäljellä')} 是什么意思？”，孩子说出“剩下的”就过关</div></div>
    <div class="row" data-row="desk"><div class="e">✏️</div><div class="t"><span class="k">书桌 5 分钟：</span>只看第 1 题</div></div>
    <div class="sub">
      <div class="l" data-row="l1"><span class="tag">夸</span>“你的加法 24 + 9 算得一点没错。”</div>
      <div class="l" data-row="l2"><span class="tag">问</span>① “这题最后想知道什么？”<br>② “买了书以后，钱变多了还是变少了？”</div>
      <div class="l" data-row="l3"><span class="tag">兜底</span>“10 欧花掉 3 欧，还剩几欧？那 Eetu 的钱呢？”</div>
    </div>
    <div class="row" data-row="keys"><div class="e">🔑</div><div class="t"><span class="k">关键词：</span>${fi('jäljellä')} – 剩下 · ${fi('viikossa')} – 一周里（7 天）· ${fi('yhteensä')} – 一共</div></div>
    <div class="row" data-row="next"><div class="e">📅</div><div class="t"><span class="k">下一步：</span>明天 12/4 晚饭时问复习卡 ①</div></div>
  </div>`,
  review: () => `<div class="card review">
    <div class="hd"><span>🗓 复习卡</span><small>12/4 · 12/6 · 12/10 晚饭时各问一次</small></div>
    <div class="q"><span class="num">1</span><span class="a">“你有 30 欧，花了 12 欧，${fi('jäljellä')} 是多少？”</span><div class="ok">✅ 孩子说出：用减法，18 欧</div><div class="tip">💡 答不上来就提示：${fi('jäljellä')} 是“剩下”</div></div>
    <div class="q"><span class="num">2</span><span class="a">“每天读 12 页，${fi('viikossa')} 读几页？”</span><div class="ok">✅ 孩子说出：12 · 7 = 84 页</div><div class="tip">💡 答不上来就提示：${fi('viikko')} 是一周，一周有几天？</div></div>
    <div class="q"><span class="num">3</span><span class="a">“2/3 + 1/6 等于多少？第一步做什么？”</span><div class="ok">✅ 孩子说出：先通分，4/6 + 1/6 = 5/6</div><div class="tip">💡 答不上来就提示：分母不一样，能直接加吗？</div></div>
  </div>`,
  notif: () => `<div class="notif"><div class="ic"><div class="m">12月</div><div class="d">4</div></div><div class="tx"><div class="top"><span>日历</span><span>现在</span></div><div class="ti">🍚 饭桌复习 3 题（30 秒/题）</div><div class="de">今天 18:30 · 今晚随口问孩子几个问题</div></div></div>`,
};
export function mount(root = document) {
  root.querySelectorAll('[data-c]').forEach((el) => { const [name, arg] = el.dataset.c.split('|'); el.innerHTML = C[name](arg); });
}
