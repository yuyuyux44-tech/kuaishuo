import { filterRecords } from './filter-records.mjs';

const records=[
  {expression:'a cup of coffee',meaning:'一杯咖啡',example:'I had a cup of coffee before work.',type:'词块',source:'手动录入',state:'独立表达',pronunciation:'连读',today:true,due:false},
  {expression:"I'm not sure about that",meaning:'我不太确定那件事',example:"I'm not sure about that, but I'll check.",type:'固定表达',source:'求助表达·确认收录',state:'需要提示',pronunciation:'弱读',today:true,due:true},
  {expression:'be supposed to',meaning:'应该；被期望',example:"You're supposed to submit it by Friday.",type:'词块',source:'表达优化·确认收录',state:'未复习',pronunciation:'',today:false,due:true},
  {expression:'figure out',meaning:'弄清楚；想出办法',example:"We'll figure it out together.",type:'词块',source:'手动录入',state:'灵活运用',pronunciation:'失去爆破',today:false,due:false},
  {expression:'actually',meaning:'实际上；其实',example:'Actually, I changed my mind.',type:'陌生单词',source:'求助表达·确认收录',state:'未复习',pronunciation:'重音',today:false,due:true}
];

const sections={
  library:{title:'我的口语词块库',description:'把真正想说的英语，安静地收在这里。',tabs:[['all','全部表达'],['today','今日收录'],['due','待复习'],['pronunciation','发音标记']]},
  add:{title:'新增记录',description:'把对话之外遇到的好表达，也收进自己的词块库。',tabs:[['chunk','词块'],['pattern','固定表达'],['word','陌生单词']]},
  review:{title:'学习复盘',description:'只负责回看发生过什么，不催促你完成任务。',tabs:[['day','今日'],['week','本周'],['history','历史记录']]}
};
let section='library',tab='all';
const content=document.querySelector('#page-content');
const secondary=document.querySelector('#secondary-nav');

function setSection(next){section=next;tab=sections[next].tabs[0][0];document.querySelectorAll('.primary-item').forEach(b=>b.classList.toggle('active',b.dataset.section===next));render();}
function render(){const cfg=sections[section];document.querySelector('#page-title').textContent=cfg.title;document.querySelector('#page-description').textContent=cfg.description;secondary.replaceChildren(...cfg.tabs.map(([id,label])=>{const b=document.createElement('button');b.className=`secondary-tab${id===tab?' active':''}`;b.textContent=label;b.onclick=()=>{tab=id;render()};return b;}));if(section==='library')renderLibrary();if(section==='add')renderAdd();if(section==='review')renderReview();}
function tags(r){return `<div class="record-meta"><span class="tag type">${r.type}</span><span class="tag source">${r.source}</span><span class="tag state">${r.state}</span>${r.pronunciation?`<span class="tag sound">${r.pronunciation}</span>`:''}</div>`;}
function libraryScope(){let list=records;if(tab==='today')list=list.filter(r=>r.today);if(tab==='due')list=list.filter(r=>r.due);if(tab==='pronunciation')list=list.filter(r=>r.pronunciation);return list;}
function recordMarkup(record){return `<article class="record"><div class="record-pin" aria-hidden="true">✦</div><div class="expression"><h2>${record.expression}</h2><p>${record.meaning}</p></div><p class="example">${record.example}</p>${tags(record)}</article>`;}
function updateLibraryResults(){
  const list=filterRecords(libraryScope(),{query:document.querySelector('#search').value,type:document.querySelector('#type-filter').value,state:document.querySelector('#state-filter').value});
  document.querySelector('#result-count').textContent=`${list.length} 条表达`;
  const target=document.querySelector('#record-list');
  target.innerHTML=list.length?list.map(recordMarkup).join(''):`<div class="empty"><div class="empty-cat"><img src="./assets/kuaikuai.png" alt="块块没有找到匹配记录"></div><h2>块块翻遍了，暂时没找到</h2><p>换个关键词，或者放宽一个筛选条件试试。</p></div>`;
}
function renderLibrary(){
  content.innerHTML=`<section class="library-welcome"><div><span class="eyebrow">Kuaikuai's expression cabinet</span><h2>今天想找哪一句？</h2><p>英文、中文和例句都可以搜索，块块会替你从柜子里翻出来。</p></div><div class="keeper"><div class="keeper-bubble">交给我来找！</div><img src="./assets/kuaikuai.png" alt="词块库管理员块块"></div></section><div class="filter-card"><div class="toolbar"><label class="search"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-4-4"></path></svg><input id="search" placeholder="搜索英文表达、中文含义或例句"></label><label class="select-wrap"><span>内容类型</span><select id="type-filter"><option>全部类型</option><option>词块</option><option>固定表达</option><option>陌生单词</option></select></label><label class="select-wrap"><span>学习状态</span><select id="state-filter"><option>全部状态</option><option>未复习</option><option>需要提示</option><option>独立表达</option><option>灵活运用</option></select></label></div></div><div class="result-line"><strong id="result-count"></strong><span>按最近收录排序</span></div><div class="record-list" id="record-list"></div>`;
  ['search','type-filter','state-filter'].forEach(id=>document.querySelector(`#${id}`).addEventListener(id==='search'?'input':'change',updateLibraryResults));
  updateLibraryResults();
}
function renderAdd(){const names={chunk:'词块',pattern:'固定表达',word:'陌生单词'};content.innerHTML=`<div class="form-layout"><form class="record-form" id="demo-form"><div class="field"><label>英文${names[tab]} *</label><input required placeholder="例如：a cup of coffee"></div><div class="field"><label>中文含义 *</label><input required placeholder="用自己的话记下它的意思"></div><div class="field"><label>用法说明 <span>帮助未来的自己正确使用</span></label><textarea placeholder="适用情境、固定搭配或接续规则"></textarea></div><div class="field"><label>例句</label><textarea placeholder="写一个你真的可能说出口的句子"></textarea></div><div class="field-row"><div class="field"><label>发音练习点 <span>可选</span></label><input placeholder="如：连读、弱读、失去爆破"></div><div class="field"><label>收录来源</label><input value="手动录入" disabled></div></div><button class="primary-action" type="submit">保存到我的词块库</button></form><aside class="form-companion"><img src="./assets/kuaikuai.png" alt="块块陪你记录"><h2>块块会替你收好</h2><p>先记录真正想用的表达。暂时没有用法或发音点也没关系，之后可以继续补充。</p></aside></div>`;document.querySelector('#demo-form').onsubmit=e=>{e.preventDefault();showToast('视觉样板：这条记录没有写入真实数据库');e.target.reset();};}
function renderReview(){const label=tab==='day'?'今天':tab==='week'?'本周':'历史';content.innerHTML=`<section class="review-hero"><div><span class="eyebrow">块块的整理手记</span><h2>${label}的词块变化，一眼看清</h2><p>这里只有已经发生的记录，不催你打卡，也不会制造焦虑。</p></div><div class="review-cat"><img src="./assets/kuaikuai.png" alt="块块正在整理学习记录"><span>我都记好啦</span></div></section><div class="review-summary"><div class="review-number"><strong>${tab==='day'?'3':tab==='week'?'12':'48'}</strong><span>${label}收录</span></div><div class="review-number"><strong>${tab==='day'?'2':tab==='week'?'7':'21'}</strong><span>状态发生变化</span></div><div class="review-number"><strong>${tab==='day'?'1':tab==='week'?'4':'16'}</strong><span>新增发音点</span></div></div><div class="timeline"><section class="timeline-group"><div class="timeline-date"><strong>${label}</strong><span>表达记录</span></div><div class="timeline-items"><article class="timeline-entry"><div><h3>I'm not sure about that</h3><p>求助表达·确认收录 · 从未复习变为需要提示</p></div><span class="tag state">需要提示</span></article><article class="timeline-entry"><div><h3>a cup of coffee</h3><p>手动录入 · 增加发音提示“连读”</p></div><span class="tag sound">有发音点</span></article><article class="timeline-entry"><div><h3>figure out</h3><p>表达优化·确认收录 · 已能在新情境中灵活使用</p></div><span class="tag state">灵活运用</span></article></div></section></div>`;}
function showToast(text){const toast=document.querySelector('#toast');toast.textContent=text;toast.classList.add('show');setTimeout(()=>toast.classList.remove('show'),2800)}
document.querySelectorAll('.primary-item').forEach(button=>button.onclick=()=>setSection(button.dataset.section));
render();
