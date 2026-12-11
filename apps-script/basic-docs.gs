/**
 * 기초자료 받기 (경영지원 비서 → 고객 → 구글 드라이브)
 *
 * 경영지원 비서 [기초자료 요청]이 구글시트 「비서 기록」 '기초자료요청' 탭에 요청 줄(요청ID = 추측할 수 없는 링크 키)을 만들고,
 * 고객은 알림톡으로 받은 링크(이 웹 앱 주소?k=요청ID)에서 항목마다 파일을 올리거나 [해당 없음]을 누른다.
 * 올린 파일은 드라이브 「기초자료 (엑스퍼트 강남) / 업체명 / 항목」 폴더에 저장되고 '기초자료수령' 탭에 한 줄씩 남는다.
 * 경영지원 비서의 [받은 자료 · 봇 알림]이 이 기록을 읽어 플로우 방에 알린다.
 *
 * 설치
 *  1. script.google.com → 새 프로젝트 → 이 파일 내용을 붙여넣기 → 저장
 *  2. 배포 → 새 배포 → 유형 '웹 앱' → 실행: 나 / 액세스: 모든 사용자 → 배포 → 권한 허용
 *  3. 나온 웹 앱 URL(…/exec)을 경영지원 비서 [기초자료 요청] → '업로드 페이지 주소'에 저장
 *  (선택) 프로젝트 설정 → 스크립트 속성
 *     ROOT_FOLDER_ID : 자료를 모을 드라이브 폴더 ID (공유 드라이브 폴더도 돼요). 비우면 내 드라이브에 '기초자료 (엑스퍼트 강남)' 폴더를 만들어요
 *     NOTIFY_EMAIL   : 자료가 들어오면 메일로도 받을 주소 (업체마다 20분에 한 번까지)
 */
const SHEET_ID = '1lZViT9f-qtW2_yc4bPmd2uiOcRzTk4L8prvPH3Kf0oI';
const TAB_REQ = '기초자료요청';
const TAB_RCV = '기초자료수령';
const ROOT_NAME = '기초자료 (엑스퍼트 강남)';
const MAX_MB = 25;
const VALID_DAYS = 120;
// 기초자료요청 탭 열: 요청ID | 요청일시 | 요청자 | 업체명 | 대표자 | 연락처 | 사업자번호 | 구분 | 요청자료(줄바꿈) | 제출기한 | 상태 | 받은항목 | 마지막수령 | 드라이브폴더 | 알린수령수
const C = { id: 0, at: 1, by: 2, name: 3, owner: 4, phone: 5, bizNo: 6, kind: 7, items: 8, due: 9, status: 10, got: 11, last: 12, folder: 13, told: 14 };
const NA = '(해당 없음)';

function doGet(e) {
  const k = String((e && e.parameter && e.parameter.k) || '');
  const r = validKey(k) ? findReq(k) : null;
  let data;
  if (!r) data = { err: '링크가 올바르지 않아요. 받은 링크를 다시 확인해 주세요.' };
  else if (!usable(r.v)) data = { err: '이 링크는 마감됐어요. 담당자에게 새 링크를 요청해 주세요.' };
  else data = state(r);
  return HtmlService.createHtmlOutput(page(k, data))
    .setTitle('기초자료 제출 · 세무법인 엑스퍼트 강남')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/* ---------- 고객 화면에서 부르는 함수 ---------- */
function upload(p) {
  p = p || {};
  const r = need(p.k);
  const item = itemOf(r, p.item);
  const bytes = Utilities.base64Decode(String(p.data || ''));
  if (!bytes.length) throw new Error('빈 파일이에요');
  if (bytes.length > MAX_MB * 1024 * 1024) throw new Error('파일 하나는 ' + MAX_MB + 'MB까지 올릴 수 있어요');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const base = reqFolder(r);
    const folder = sub(base, safe(item));
    const stamp = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyMMdd_HHmm');
    const file = folder.createFile(Utilities.newBlob(bytes, String(p.mime || 'application/octet-stream'), stamp + '_' + safe(p.name || 'file')));
    record(r, item, String(p.name || file.getName()), file.getUrl(), Math.round(bytes.length / 1024));
  } finally { lock.releaseLock(); }
  notify(r, item, String(p.name || ''));
  return state(findReq(p.k));
}

function markNA(p) {
  p = p || {};
  const r = need(p.k);
  const item = itemOf(r, p.item);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const s = state(r);
    const it = s.items.filter(function (x) { return x.l === item; })[0];
    if (!it || (!it.na && !it.n)) record(r, item, NA, '', 0);
  } finally { lock.releaseLock(); }
  return state(findReq(p.k));
}

/* ---------- 시트 ---------- */
function ss() { return SpreadsheetApp.openById(SHEET_ID); }
function validKey(k) { return /^[A-Za-z0-9_-]{20,40}$/.test(k); }
function findReq(k) {
  const sh = ss().getSheetByName(TAB_REQ);
  if (!sh || !validKey(k)) return null;
  const v = sh.getDataRange().getValues();
  for (let i = 1; i < v.length; i++) if (String(v[i][C.id]) === k) return { row: i + 1, v: v[i], sh: sh };
  return null;
}
function need(k) {
  const r = validKey(String(k || '')) ? findReq(String(k)) : null;
  if (!r) throw new Error('링크가 올바르지 않아요');
  if (!usable(r.v)) throw new Error('이 링크는 마감됐어요');
  return r;
}
function usable(v) {
  if (/마감|취소/.test(String(v[C.status] || ''))) return false;
  const at = v[C.at] instanceof Date ? v[C.at] : new Date(String(v[C.at] || '').replace(' ', 'T') + ':00+09:00');
  return isNaN(at) || (Date.now() - at.getTime()) < VALID_DAYS * 864e5;
}
function itemsOf(v) {
  const a = String(v[C.items] || '').split('\n').map(function (s) { return s.trim(); }).filter(String);
  a.push('기타 자료');
  return a;
}
function itemOf(r, item) {
  item = String(item || '');
  if (itemsOf(r.v).indexOf(item) < 0) throw new Error('없는 항목이에요');
  return item;
}
function rcvRows(k) {
  const sh = ss().getSheetByName(TAB_RCV);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 8).getValues().filter(function (x) { return String(x[1]) === k; });
}
function state(r) {
  const got = rcvRows(String(r.v[C.id]));
  const items = itemsOf(r.v).map(function (l) {
    const mine = got.filter(function (x) { return String(x[3]) === l; });
    return { l: l, n: mine.filter(function (x) { return String(x[4]) !== NA; }).length, na: mine.some(function (x) { return String(x[4]) === NA; }) };
  });
  const due = r.v[C.due] instanceof Date ? Utilities.formatDate(r.v[C.due], 'Asia/Seoul', 'yyyy-MM-dd') : String(r.v[C.due] || '');
  return { name: String(r.v[C.name] || ''), owner: String(r.v[C.owner] || ''), due: due, items: items };
}
function record(r, item, name, url, kb) {
  const now = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm');
  let sh = ss().getSheetByName(TAB_RCV);
  if (!sh) { sh = ss().insertSheet(TAB_RCV); sh.appendRow(['수령일시', '요청ID', '업체명', '항목', '파일명', '파일 링크', '크기(KB)', '메모']); }
  sh.appendRow([now, String(r.v[C.id]), String(r.v[C.name] || ''), item, name, url, kb || '', '']);
  const s = state(r);
  const done = s.items.filter(function (x) { return x.n || x.na; }).map(function (x) { return x.l + (x.na && !x.n ? ' (해당 없음)' : ''); });
  const asked = s.items.filter(function (x) { return x.l !== '기타 자료'; });
  const all = asked.every(function (x) { return x.n || x.na; });
  r.sh.getRange(r.row, C.status + 1, 1, 3).setValues([[all ? '수령 완료' : '수령 중', done.join('\n'), now]]);
}
function root() {
  const id = PropertiesService.getScriptProperties().getProperty('ROOT_FOLDER_ID');
  if (id) return DriveApp.getFolderById(id);
  const it = DriveApp.getRootFolder().getFoldersByName(ROOT_NAME);
  return it.hasNext() ? it.next() : DriveApp.getRootFolder().createFolder(ROOT_NAME);
}
function reqFolder(r) {
  const saved = String(r.v[C.folder] || '');
  const m = /\/folders\/([\w-]+)/.exec(saved);
  if (m) { try { return DriveApp.getFolderById(m[1]); } catch (e) {} }
  const biz = String(r.v[C.bizNo] || '').replace(/\D/g, '');
  const f = sub(root(), safe(String(r.v[C.name] || '업체') + ' (' + (biz || String(r.v[C.id]).slice(0, 6)) + ')'));
  r.sh.getRange(r.row, C.folder + 1).setValue(f.getUrl());
  return f;
}
function sub(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}
function safe(s) { return String(s || '').replace(/[\\/:*?"<>|#%\u0000-\u001f]/g, '_').slice(0, 120) || '_'; }
function notify(r, item, name) {
  const to = PropertiesService.getScriptProperties().getProperty('NOTIFY_EMAIL');
  if (!to) return;
  const key = 'n_' + String(r.v[C.id]);
  const cache = CacheService.getScriptCache();
  if (cache.get(key)) return;
  cache.put(key, '1', 1200);
  try {
    MailApp.sendEmail(to, '[기초자료 수령] ' + String(r.v[C.name] || ''), String(r.v[C.name] || '') + ' — ' + item + ': ' + name + '\n\n전체 현황은 경영지원 비서 [기초자료 요청] → [받은 자료 · 봇 알림]에서 확인하세요.');
  } catch (e) {}
}

/* ---------- 고객 화면 ---------- */
function page(k, data) {
  const json = JSON.stringify({ k: k, d: data }).replace(/</g, '\\u003c').replace(new RegExp('[' + String.fromCharCode(0x2028, 0x2029) + ']', 'g'), '');
  return '<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><base target="_top">' +
    '<style>' +
    'body{margin:0;font-family:-apple-system,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;background:#f4f6fb;color:#1b2333}' +
    '.w{max-width:620px;margin:0 auto;padding:22px 16px 60px}h1{font-size:20px;margin:6px 0 4px}.sub{color:#5b6476;font-size:14px;line-height:1.6;margin:0 0 16px}' +
    '.it{background:#fff;border:1px solid #e3e7ef;border-radius:14px;padding:14px;margin-bottom:10px;display:flex;gap:10px;align-items:center;flex-wrap:wrap}' +
    '.it b{flex:1 1 220px;font-size:15px}.it small{display:block;color:#5b6476;font-weight:400;margin-top:3px}' +
    '.ok{color:#0b7a4b}.btn{border:0;border-radius:10px;padding:10px 14px;font-size:14px;font-weight:600;cursor:pointer;background:#1f4fff;color:#fff}' +
    '.btn.g{background:#eef1f7;color:#1b2333}.btn:disabled{opacity:.5}.msg{position:sticky;bottom:12px;background:#1b2333;color:#fff;border-radius:12px;padding:12px 14px;font-size:14px;display:none}' +
    '.err{background:#fff;border:1px solid #f1c4c4;border-radius:14px;padding:18px;color:#a12626}.foot{color:#7a8194;font-size:12px;margin-top:18px;line-height:1.6}' +
    '</style></head><body><div class="w" id="app"></div><script>var D=' + json + ';' +
    'var app=document.getElementById("app");' +
    'function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e}' +
    'function say(t){var m=document.querySelector(".msg");m.textContent=t;m.style.display=t?"block":"none"}' +
    'function draw(d){app.innerHTML="";var h=el("p","sub","세무법인 엑스퍼트 강남");app.appendChild(h);' +
    'if(d.err){app.appendChild(el("div","err",d.err));return}' +
    'app.appendChild(el("h1",null,(d.name||"")+" 기초자료 제출"));' +
    'app.appendChild(el("p","sub","항목마다 [올리기]로 사진·파일을 올리거나, 없는 자료는 [해당 없음]을 눌러 주세요."+(d.due?" 제출 기한: "+d.due:"")+" 휴대폰으로 사진을 바로 찍어 올려도 돼요."));' +
    'd.items.forEach(function(it){var row=el("div","it"),b=el("b",null,it.l),s=el("small",it.n||it.na?"ok":"",it.n?"올림 "+it.n+"개 ✓":it.na?"해당 없음으로 표시했어요":"아직 안 올렸어요");b.appendChild(s);row.appendChild(b);' +
    'var f=document.createElement("input");f.type="file";f.multiple=true;f.accept="image/*,application/pdf,.xls,.xlsx,.csv,.hwp,.doc,.docx,.zip";f.style.display="none";' +
    'var up=el("button","btn",it.n?"더 올리기":"올리기");up.onclick=function(){f.click()};f.onchange=function(){send(it.l,[].slice.call(f.files),0)};row.appendChild(up);row.appendChild(f);' +
    'if(!it.n&&!it.na&&it.l!=="기타 자료"){var na=el("button","btn g","해당 없음");na.onclick=function(){na.disabled=true;say("저장하는 중…");google.script.run.withSuccessHandler(function(x){say("");draw(x)}).withFailureHandler(fail).markNA({k:D.k,item:it.l})};row.appendChild(na)}' +
    'app.appendChild(row)});' +
    'app.appendChild(el("div","msg",""));app.appendChild(el("p","foot","올린 자료는 세무법인 엑스퍼트 강남 담당자만 볼 수 있어요. 파일 하나는 ' + MAX_MB + 'MB까지 올릴 수 있어요. 문의는 담당자에게 해 주세요."))}' +
    'function fail(e){say("⚠️ "+((e&&e.message)||e)+" 다시 시도해 주세요.")}' +
    'function send(item,files,i){if(i>=files.length){say("다 올렸어요. 감사합니다!");return}var f=files[i];' +
    'if(f.size>' + MAX_MB + '*1048576){say(f.name+": ' + MAX_MB + 'MB가 넘어요");return send(item,files,i+1)}' +
    'say(item+" 올리는 중… ("+(i+1)+"/"+files.length+") "+f.name);var r=new FileReader();' +
    'r.onload=function(){google.script.run.withSuccessHandler(function(x){draw(x);send(item,files,i+1)}).withFailureHandler(fail).upload({k:D.k,item:item,name:f.name,mime:f.type,data:String(r.result).split(",")[1]||""})};' +
    'r.onerror=function(){fail("파일을 읽지 못했어요")};r.readAsDataURL(f)}' +
    'draw(D.d);</script></body></html>';
}
