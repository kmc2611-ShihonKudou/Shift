import {busy, end, request, respond, start, status} from './model.mjs';

const app = document.querySelector('#app');
const switchButton = document.querySelector('#switch');
const message = document.querySelector('#message');
const key = 'shift-relay-v1';
const tomorrow = new Date();
tomorrow.setDate(tomorrow.getDate() + 1);
const dateInput = date => [date.getFullYear(), date.getMonth()+1, date.getDate()].map(n => String(n).padStart(2,'0')).join('-');
const date = dateInput(tomorrow);
const demo = {
  people:[{id:'S001',name:'佐藤 葵'},{id:'S002',name:'鈴木 蓮'},{id:'S003',name:'高橋 結衣'},{id:'S004',name:'田中 悠斗'}],
  shifts:[{id:'demo-1',date,start:'10:00',end:'17:00',staff:'S001',job:'受付'},{id:'demo-2',date,start:'13:00',end:'18:00',staff:'S003',job:'レジ'}],
  requests:[]
};
let db = read();
let user = null;
let calling = false;
let selected = '';
let noticeTimer;

function read() {
  return JSON.parse(localStorage.getItem(key)) ?? structuredClone(demo);
}
async function save(change) {
  const write = () => {
    const next = read();
    change(next);
    localStorage.setItem(key, JSON.stringify(next));
    db = next;
  };
  if (navigator.locks) await navigator.locks.request(key,write);
  else write();
}
function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function name(id) { return esc(db.people.find(p=>p.id===id)?.name ?? id); }
function dateLabel(s) {
  const [y,m,d] = s.date.split('-').map(Number);
  const year = y === new Date().getFullYear() ? '' : y+'年';
  return year+m+'月'+d+'日 '+s.start+'〜'+(s.end<s.start?'翌日 ':'')+s.end;
}
const job = s => s.job ? '<p class="muted">'+esc(s.job)+'</p>' : '';
const icon = s => '<span aria-hidden="true">'+s+'</span> ';
const btn = (action,label,value='',style='quiet') => '<button class="'+style+'" data-action="'+action+'" data-value="'+esc(value)+'">'+label+'</button>';
const shiftOf = r => db.shifts.find(s=>s.id===r.shift);
const sorted = () => db.shifts.slice().sort((a,b)=>start(a)-start(b));
const empty = str => '<p class="muted">'+str+'</p>';
function badge(r) {
  const states = {
    filled:['good','✓','代わりの人が見つかりました'],
    searching:['','◷','現在、代わりの人を探しています'],
    unfilled:['warn','!','代わりがまだ見つかっていません']
  };
  const [style,symbol,label]=states[status(r,shiftOf(r))];
  return '<span class="badge '+style+'" data-status="'+r.id+'">'+icon(symbol)+label+'</span>';
}
function detail(s) { return '<h3>'+dateLabel(s)+'</h3>'+job(s); }
function section(label,content) { return '<section class="panel"><h2>'+label+'</h2><div class="stack">'+content+'</div></section>'; }
function requestCard(r,admin=false) {
  const s=shiftOf(r);
  const response = {yes:'入れる',no:'難しい',pending:r.replacement || end(s)<=Date.now() ? '受付終了' : '未回答'};
  const list = Object.entries(r.candidates).map(([id,a])=>'<li>'+name(id)+'さん · '+response[a]+'</li>').join('');
  return '<article class="entry">'+badge(r)+detail(s)
  +(r.replacement ? '<p><strong>'+name(r.absent)+'さんの代わりに'+name(r.replacement)+'さんが入ります</strong></p>' : admin ? '<p>申請者 '+name(r.absent)+'さん</p>' : '')
  +(admin ? '<h3 class="heading-gap">交代依頼を送ったスタッフ</h3>'+(list?'<ul class="req-list">'+list+'</ul>':empty('候補者がいません')) : '')+'</article>';
}
function draw() {
  switchButton.hidden = !user;
  if (!user) {
    app.innerHTML='<div class="hero"><div><h1 tabindex="-1">誰として使いますか？</h1><p class="muted">名前を選ぶと、自分のシフトと交代依頼が表示されます。</p></div></div><div class="grid people">'
      +db.people.map(p=>btn('person',icon('♙')+esc(p.name),p.id,'quiet wide')).join('')
      +btn('admin',icon('⚙')+'管理者','','quiet wide')+'</div>';
    return;
  }
  if (user.type==='admin') {
    const staffSelect=db.people.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+'</option>').join('');
    const forms=section(icon('＋')+'シフト登録','<form id="shift-form" class="fields"><label class="full">日付<input required type="date" name="date" value="'+date+'"></label><label>開始時間<input required type="time" name="start"></label><label>終了時間<input required type="time" name="end"></label><label class="full">担当スタッフ<select name="staff" required>'+staffSelect+'</select></label><label class="full">担当業務（任意）<input name="job" maxlength="80"></label><button class="full">シフトを登録</button></form>')
      +section(icon('♙')+'スタッフ登録','<form id="staff-form" class="fields"><label>名前<input name="name" maxlength="50" required></label><label>ID<input name="id" maxlength="40" required></label><button class="full">スタッフを登録</button></form><p class="muted">'+db.people.map(p=>esc(p.name)+'（'+esc(p.id)+'）').join('、')+'</p>');
    app.innerHTML='<div class="hero"><h1 tabindex="-1">シフト管理</h1></div><div class="grid"><div class="stack">'
      +section(icon('◷')+'欠勤申請',db.requests.map(r=>requestCard(r,true)).join('')||empty('欠勤申請はありません'))
      +section(icon('▦')+'登録済みシフト',sorted().map(s=>'<article class="entry">'+detail(s)+'<p>'+name(s.staff)+'さん</p></article>').join('')||empty('シフトはありません'))
      +'</div><div class="stack">'+forms+'</div></div>';
    return;
  }
  const shifts=sorted().filter(s=>s.staff===user.id && end(s)>Date.now());
  const open=s=>db.requests.some(r=>r.shift===s.id && !r.replacement);
  const eligible=shifts.filter(s=>!open(s));
  const selection=eligible.find(s=>s.id===selected);
  const pending=db.requests.filter(r=>r.candidates[user.id]==='pending'&&!r.replacement&&end(shiftOf(r))>Date.now());
  const sent=db.requests.filter(r=>r.absent===user.id);
  const cover=db.requests.filter(r=>r.replacement===user.id);
  if(calling){
    const options=eligible.map(s=>'<option value="'+s.id+'"'+(selection?.id===s.id?' selected':'')+'>'+dateLabel(s)+(s.job?' · '+esc(s.job):'')+'</option>').join('');
    app.innerHTML='<div class="hero"><h1 tabindex="-1">休むシフトを選ぶ</h1>'+btn('cancel','キャンセル')+'</div><div class="stack">'
      +section(icon('▦')+'欠勤連絡',options?'<form id="absence-form" class="stack"><label>休みたいシフト<select id="shift-select" required name="shift"><option value="">シフトを選択</option>'+options+'</select></label>'
        +'<div class="entry" id="confirmation" aria-live="polite">'+(selection?detail(selection)+'<p>'+name(user.id)+'さんの欠勤連絡を送信し、空いているスタッフに交代依頼を表示します。</p>':empty('選んだシフトの内容がここに表示されます。'))+'</div><button '+(!selection?'disabled':'')+'>送信する</button></form>':empty('申請できるシフトはありません'))+'</div>';
    return;
  }
  app.innerHTML='<div class="hero"><div><h1 tabindex="-1">'+name(user.id)+'さん</h1></div>'+btn('absence',icon('＋')+'休む','','danger')+'</div><div class="grid"><div class="stack">'
    +section(icon('↔')+'交代依頼',pending.map(r=>{
      const s=shiftOf(r);
      const conflict=busy(db,user.id,s);
      return '<article class="entry"><h3>'+dateLabel(s)+'のシフトに入れますか？</h3>'+job(s)+'<p class="muted">'+name(r.absent)+'さんの交代依頼</p>'
        +(conflict?empty('同じ時間帯に別のシフトがあります。'):'')+'<div class="actions">'
        +(conflict?'':btn('yes',icon('✓')+'入れる',r.id,'primary'))+btn('no',icon('−')+'難しい',r.id)+'</div></article>';
    }).join('')+cover.map(r=>'<article class="entry"><span class="badge good">'+icon('✓')+'交代が確定しました</span>'+detail(shiftOf(r))+'<p>'+name(r.absent)+'さんの代わりに入ります</p></article>').join('')||empty('交代依頼はありません'))
    +section(icon('◷')+'欠勤連絡の状況',sent.map(r=>requestCard(r)).join('')||empty('送信した欠勤連絡はありません'))
    +'</div>'+section(icon('▦')+'自分のシフト',shifts.map(s=>'<article class="entry">'+detail(s)+(open(s)?'<p class="muted">欠勤連絡済み</p>':'')+'</article>').join('')||empty('今後のシフトはありません'))+'</div>';
}
function flash(text) {
  clearTimeout(noticeTimer);
  message.textContent=text;
  noticeTimer=setTimeout(()=>message.textContent='',5000);
}
function navigate() {
  draw();
  window.scrollTo(0,0);
  app.querySelector('h1').focus();
}
switchButton.addEventListener('click',()=>{user=null; calling=false; selected=''; navigate();});
app.addEventListener('click',async e=>{
  const clicked=e.target.closest('button[data-action]');
  if(!clicked)return;
  const {action,value}=clicked.dataset;
  if(action==='person'||action==='admin'){
    user={type:action,id:value};
    navigate();
  }else if(action==='absence'||action==='cancel'){
    calling=action==='absence';
    selected='';
    navigate();
  }else if(action==='yes'||action==='no'){
    clicked.disabled=true;
    try{
      await save(data=>respond(data,user.id,value,action));
      draw();
      flash(action==='yes'?'交代が確定しました。':'回答を送りました。');
    }catch(error){db=read();draw();flash(error.message);}
  }
});
app.addEventListener('change',e=>{
  if(e.target.id==='shift-select'){
    selected=e.target.value;
    const s=db.shifts.find(s=>s.id===selected);
    document.querySelector('#confirmation').innerHTML=s ? detail(s)+'<p>'+name(user.id)+'さんの欠勤連絡を送信し、空いているスタッフに交代依頼を表示します。</p>' : empty('選んだシフトの内容がここに表示されます。');
    document.querySelector('#absence-form button').disabled=!s;
  }
});
app.addEventListener('submit',async e=>{
  e.preventDefault();
  const form=e.target;
  const data=Object.fromEntries(new FormData(form));
  const submit=form.querySelector('button');
  submit.disabled=true;
  try{
    if(form.id==='absence-form'){
      await save(db=>request(db,user.id,data.shift));
      calling=false;
      selected='';
      navigate();
      flash('欠勤連絡を送信しました。');
    }else if(form.id==='staff-form'){
      const id=data.id.trim(), name=data.name.trim();
      if(!id||!name) throw Error('名前とIDを入力してください。');
      if(['__proto__','constructor','prototype'].includes(id)) throw Error('別のスタッフIDを入力してください。');
      await save(db=>{
        if(db.people.some(p=>p.id===id)) throw Error('このIDはすでに登録されています。');
        db.people.push({id,name});
      });
      draw();
      flash('スタッフを登録しました。');
    }else if(form.id==='shift-form'){
      const shift={...data,job:data.job.trim(),id:crypto.randomUUID()};
      if(shift.start===shift.end)throw Error('開始時間と終了時間を変えてください。');
      await save(db=>{
        if(busy(db,shift.staff,shift))throw Error('このスタッフは同じ時間帯に別のシフトがあります。');
        db.shifts.push(shift);
      });
      draw();
      flash('シフトを登録しました。');
    }
  }catch(error){flash(error.message);}
  finally{submit.disabled=false;}
});
window.addEventListener('storage',e=>{
  if(e.key===key){
    db=read();
    const drafts=[...app.querySelectorAll('form')].map(f=>[f.id,[...new FormData(f)]]);
    draw();
    for(const [id,fields] of drafts){
      const form=document.getElementById(id);
      if(!form || id==='absence-form')continue;
      for(const [field,value] of fields) form.elements.namedItem(field).value=value;
    }
  }
});
setInterval(()=>{
  app.querySelectorAll('[data-status]').forEach(el=>{
    const r=db.requests.find(r=>r.id===el.dataset.status);
    if(r){
      const updated=badge(r);
      if(el.outerHTML!==updated){
        const temp=document.createElement('template');
        temp.innerHTML=updated;
        const replacement=temp.content.firstElementChild;
        if(el.textContent!==replacement.textContent) el.replaceWith(replacement);
      }
    }
  });
},5000);
draw();
