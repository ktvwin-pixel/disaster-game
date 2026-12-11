/**
 * 우리 동네 살얼음 수호대 · 이용신청 처리 서버 (Google Apps Script)
 *
 * 하는 일
 *  - 시범운영(2027년 12월 31일까지): 이메일 + 사는 곳(동)을 받으면 이용 코드를 바로 만들어 메일로 보냄
 *  - 유료 운영(2028년 1월 1일 01시부터): 신청을 "입금대기"로 받고 관리자에게 알림 메일을 보냄.
 *    관리자가 입금을 확인하고 관리자 화면에서 [코드 발급]을 누르면 그때 코드를 만들어 이용자 메일로 보냄
 *  - 이용 기간: 코드를 처음 쓴 날짜·시각부터 365일. 지나면 코드가 멈추고, 다시 쓰려면 연장 신청(유료)
 *  - 코드 재발급(이용 기간 안): 무료. 새 코드는 남은 기간만 쓸 수 있음
 *  - 실천 확인, 결빙 지점 기록
 *
 * 설치·변경 뒤에는: setup 실행(처음 한 번) → setupAdmin 실행(관리자 비밀번호 만들기, 처음 한 번)
 *                  → 배포 > 배포 관리 > 수정(연필) > 버전: 새 버전 > 배포
 */

// ===== 설정 =====
const APP_NAME = '우리 동네 살얼음 수호대';
const APP_URL = 'https://ktvwin-pixel.github.io/disaster-game/icewatch/';
const SEND_MAIL = true;
const REISSUE_WAIT_SEC = 60;

const PAID_FROM = new Date('2028-01-01T01:00:00+09:00'); // 이 시각부터 유료
const PAID_FROM_TEXT = '2028년 1월 1일 01시';
const PRICE = 20000;                 // 1인 이용료 (부가가치세 포함)
const VALID_DAYS = 365;              // 처음 쓴 때부터 이용 기간
// 입금 계좌: 여기에 적거나, 프로젝트 설정 > 스크립트 속성에 BANK_INFO 로 넣으세요.
// 예) ○○은행 000-0000-0000 예금주 KOREA CONTENTS LAB
const BANK_INFO = '하나은행 661-910505-07007';
const PAY_MAIL = '2025koreacl@gmail.com'; // 송금 확인 메일 받는 곳
// 입금 확인 요청 알림을 받을 메일 (시트 주인 계정에도 함께 보내요)
const ADMIN_EMAILS = ['2025koreacl@gmail.com'];

const TZ = 'Asia/Seoul';
const T_USERS = '신청자', T_REISSUE = '재발급기록', T_ACT = '실천확인', T_SPOT = '결빙지점';
const H_USERS = ['신청번호','신청일시','이메일','시도','시군구','읍면동','연령구분','개인정보 동의일시','현재 이용코드','코드 발급일시','재발급 횟수','재발급 이력(누적)','마지막 이용일시','이용 확인 횟수',
                 '상태','입금자명','이용료','입금확인일시','처음 사용일시','이용 만료일시','닉네임'];
const H_REISSUE = ['재발급일시','신청번호','이메일','이전 코드','새 코드','누적 재발급 횟수'];
const H_ACT = ['응답일시','신청번호','시도','시군구','읍면동','확인 시점','장소','조치 여부','안 한 이유 단계','안 한 이유'];
const H_SPOT = ['기록일시','신청번호','시도','시군구','읍면동','위도','경도','위치 설명','장소 유형','한 조치','지도 보기'];
const REASONS = {1:'문제가 이미 해결돼 있었어요',2:'위험이 작아서 조치할 필요가 없었어요',3:'시간이 없거나 바빴어요',4:'필요한 물건이나 방법이 없었어요',5:'내가 할 수 없는 규모였어요'};
const SIDO = ['서울특별시','부산광역시','대구광역시','인천광역시','광주광역시','대전광역시','울산광역시','세종특별자치시','경기도','강원특별자치도','충청북도','충청남도','전북특별자치도','전라남도','경상북도','경상남도','제주특별자치도'];
const ST_USE = '이용중', ST_WAIT = '입금대기', ST_NO = '반려';

// 열 번호 (1부터)
const C = {id:1,at:2,email:3,sido:4,sgg:5,dong:6,age:7,agree:8,code:9,codeAt:10,cnt:11,hist:12,last:13,uses:14,
           st:15,dep:16,fee:17,paidAt:18,first:19,exp:20,nick:21};

// ===== 처음 한 번 실행 =====
function setup() {
  sheet_(T_USERS, H_USERS); sheet_(T_REISSUE, H_REISSUE); sheet_(T_ACT, H_ACT); sheet_(T_SPOT, H_SPOT);
  SpreadsheetApp.getActiveSpreadsheet().setSpreadsheetTimeZone(TZ);
  if (SEND_MAIL) MailApp.getRemainingDailyQuota();
  Logger.log('준비 끝. setupAdmin 도 한 번 실행하세요.');
}

// 관리자 비밀번호를 새로 만들어 관리자 메일로 보냄 (잊어버렸을 때 다시 실행하면 바뀜)
function setupAdmin() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let k = ''; for (let i = 0; i < 12; i++) k += A.charAt(Math.floor(Math.random() * A.length));
  k = k.slice(0, 4) + '-' + k.slice(4, 8) + '-' + k.slice(8);
  PropertiesService.getScriptProperties().setProperty('ADMIN_KEY', k);
  admins_().forEach(to => MailApp.sendEmail({to:to, subject:'[' + APP_NAME + '] 관리자 비밀번호', name:APP_NAME,
    body:'관리자 화면 비밀번호: ' + k + '\n\n관리자 화면: ' + APP_URL + '#admin\n휴대전화와 PC에서 이 주소를 열고 비밀번호를 한 번 넣으면 그 기기에 기억돼요.\n\n이 메일은 다른 사람에게 보내지 마세요.'}));
  Logger.log('관리자 비밀번호를 만들어 관리자 메일로 보냈어요.');
}

// ===== 요청 받기 =====
function doGet() { return out_({ok:true, msg: APP_NAME + ' 서버가 작동 중이에요.'}); }

function doPost(e) {
  let q;
  try { q = JSON.parse(e.postData.contents); } catch (err) { return out_({ok:false, err:'BAD_REQUEST'}); }
  if (q.action === 'config') return out_(config_());
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return out_({ok:false, err:'BUSY'});
  try {
    switch (q.action) {
      case 'apply':   return out_(apply_(q));
      case 'reissue': return out_(reissue_(q));
      case 'verify':  return out_(verify_(q));
      case 'report':  return out_(report_(q));
      case 'spot':    return out_(spot_(q));
      case 'admin_list':   return out_(adminList_(q));
      case 'admin_issue':  return out_(adminIssue_(q));
      case 'admin_reject': return out_(adminReject_(q));
      default:        return out_({ok:false, err:'UNKNOWN'});
    }
  } catch (err) {
    console.error(err);
    return out_({ok:false, err:'SERVER'});
  } finally { lock.releaseLock(); }
}

function isPaid_() { return new Date().getTime() >= PAID_FROM.getTime(); }
function bank_() { return BANK_INFO || PropertiesService.getScriptProperties().getProperty('BANK_INFO') || ''; }
function config_() { return {ok:true, paid:isPaid_(), paidFrom:PAID_FROM_TEXT, price:PRICE, bank:bank_(), payMail:PAY_MAIL, validDays:VALID_DAYS}; }

// ===== 이용 신청 =====
function apply_(q) {
  const email = normEmail_(q.email), sido = clean_(q.sido, 20), sgg = clean_(q.sigungu, 30), dong = clean_(q.dong, 30);
  if (!email) return {ok:false, err:'EMAIL'};
  if (SIDO.indexOf(sido) < 0 || !sgg || !dong) return {ok:false, err:'REGION'};
  if (q.agree !== true) return {ok:false, err:'AGREE'};
  const age = q.under14 ? '만 14세 미만(보호자 동의)' : '만 14세 이상';
  if (q.under14 && q.guardian !== true) return {ok:false, err:'GUARDIAN'};
  const paid = isPaid_(), nick = clean_(q.nick, 20), dep = clean_(q.depositor, 20) || nick;
  if (paid && !nick) return {ok:false, err:'NICK'};

  const sh = sheet_(T_USERS, H_USERS), rows = sh.getDataRange().getValues(), now = now_();
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (String(r[C.email-1]).toLowerCase() !== email) continue;
    const st = status_(r), row = i + 1;
    if (st === ST_WAIT) {
      if (clean_(q.depositor, 20)) sh.getRange(row, C.dep).setValue(safe_(dep));
      if (nick) sh.getRange(row, C.nick).setValue(safe_(nick));
      return pending_(r[C.id-1], email, true, nick || String(r[C.nick-1]), String(r[C.dep-1]));
    }
    if (st === ST_USE && !expired_(r)) return {ok:false, err:'EXISTS'};
    // 이용 기간이 끝났거나 반려된 신청 → 다시 신청(연장)
    if (!paid) return issueRow_(sh, rows, row, email, now, '무료 재신청');
    sh.getRange(row, C.sido, 1, 3).setValues([[sido, sgg, dong].map(safe_)]);
    sh.getRange(row, C.st, 1, 3).setValues([[ST_WAIT, safe_(dep), PRICE]]);
    sh.getRange(row, C.nick).setValue(safe_(nick));
    notifyAdmin_(r[C.id-1], email, [sido, sgg, dong].join(' '), nick, dep, String(r[C.code-1]) ? '연장' : '신규');
    return pending_(r[C.id-1], email, false, nick, dep);
  }

  const id = 'S' + String(rows.length).padStart(6, '0');
  if (!paid) {
    const code = newCode_(rows);
    sh.appendRow([id, now, email, sido, sgg, dong, age, now, code, now, 0, '', '', 0, ST_USE, '', 0, '', '', '', nick].map(safe_));
    const mailed = mail_(email, '이용 코드가 나왔어요', '이용 신청이 끝났어요.\n\n이용 코드: ' + code + '\n\n앱 첫 화면의 "코드로 들어가기"에 이 코드를 넣으면 바로 시작할 수 있어요.\n이용 기간은 코드를 처음 쓴 때부터 ' + VALID_DAYS + '일이에요.');
    return {ok:true, code:code, id:id, sido:sido, sigungu:sgg, dong:dong, mailed:mailed};
  }
  sh.appendRow([id, now, email, sido, sgg, dong, age, now, '', '', 0, '', '', 0, ST_WAIT, dep, PRICE, '', '', '', nick].map(safe_));
  notifyAdmin_(id, email, [sido, sgg, dong].join(' '), nick, dep, '신규');
  return pending_(id, email, false, nick, dep);
}

function pending_(id, email, again, nick, dep) {
  const bank = bank_();
  if (!again) mail_(email, '이용 신청을 받았어요 (입금 안내)', '이용 신청을 받았어요. 아래 순서대로 진행해 주세요.\n\n' +
    '1. 입금: ' + (bank || '곧 따로 안내해 드려요') + ' 으로 ' + won_(PRICE) + '(부가가치세 포함)을 보내 주세요.\n' +
    '2. 송금 확인 메일: ' + PAY_MAIL + ' 로 닉네임(' + nick + '), 신청 이메일(' + email + '), 입금자명(' + dep + '), 입금 일시를 적어 보내 주세요.\n' +
    '3. 관리자가 입금을 확인하면 이 메일 주소로 이용 코드를 보내 드려요.\n\n신청번호: ' + id + '\n이용 기간은 코드를 처음 쓴 때부터 ' + VALID_DAYS + '일이에요.');
  return {ok:true, pending:true, id:id, price:PRICE, bank:bank, payMail:PAY_MAIL, again:again};
}

function notifyAdmin_(id, email, place, nick, dep, kind) {
  if (!SEND_MAIL) return;
  const body = '입금 확인을 기다리는 신청이 들어왔어요.\n\n닉네임: ' + nick + '\n입금자명: ' + dep + '\n금액: ' + won_(PRICE) + '\n구분: ' + kind + '\n신청번호: ' + id + '\n이메일: ' + email + '\n사는 곳: ' + place + '\n신청 시각: ' + now_() +
    '\n\n입금을 확인했으면 아래 관리자 화면에서 [입금 확인 · 코드 발급]을 눌러 주세요.\n' + APP_URL + '#admin';
  admins_().forEach(to => { try { MailApp.sendEmail({to:to, subject:'[입금 확인 요청] ' + nick + (dep !== nick ? '(입금자 ' + dep + ')' : '') + ' · ' + won_(PRICE) + ' · ' + kind, name:APP_NAME, body:body}); } catch (e) { console.error(e); } });
}

// ===== 코드 재발급 (이용 기간 안, 무료) =====
function reissue_(q) {
  const email = normEmail_(q.email), dong = clean_(q.dong, 30);
  if (!email || !dong) return {ok:false, err:'INPUT'};
  const cache = CacheService.getScriptCache(), ck = 'r_' + Utilities.base64EncodeWebSafe(email);
  if (cache.get(ck)) return {ok:false, err:'WAIT', wait:REISSUE_WAIT_SEC};

  const sh = sheet_(T_USERS, H_USERS), rows = sh.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (String(r[C.email-1]).toLowerCase() !== email) continue;
    if (String(r[C.dong-1]).replace(/^'/, '').trim() !== dong) return {ok:false, err:'NOT_FOUND'};
    const st = status_(r);
    if (st === ST_WAIT) return {ok:false, err:'PENDING'};
    if (st === ST_NO || !String(r[C.code-1])) return {ok:false, err:'NOT_FOUND'};
    if (expired_(r)) return {ok:false, err:'EXPIRED'};
    const now = now_(), old = String(r[C.code-1]), code = newCode_(rows), n = (Number(r[C.cnt-1]) || 0) + 1;
    const hist = (String(r[C.hist-1] || '') + (r[C.hist-1] ? '\n' : '') + n + '회 ' + now + ' → ' + code);
    sh.getRange(i + 1, C.code, 1, 4).setValues([[code, now, n, hist]]);
    sheet_(T_REISSUE, H_REISSUE).appendRow([now, r[C.id-1], email, old, code, n].map(safe_));
    cache.put(ck, '1', REISSUE_WAIT_SEC);
    const left = r[C.exp-1] ? '\n이용 기간은 처음 코드와 같아요 (' + fmt_(toDate_(r[C.exp-1])) + '까지).' : '';
    const mailed = mail_(email, '새 이용 코드가 나왔어요', '코드 재발급 신청을 받았어요.\n\n새 이용 코드: ' + code + '\n\n이전 코드는 이제 쓸 수 없어요.' + left + '\n직접 신청하지 않았다면 이 메일에 답장해 알려 주세요.');
    return {ok:true, code:code, id:r[C.id-1], sido:r[C.sido-1], sigungu:r[C.sgg-1], dong:dong, count:n, mailed:mailed};
  }
  return {ok:false, err:'NOT_FOUND'};
}

// ===== 코드 확인 (처음 쓰면 이용 기간 시작) =====
function verify_(q) {
  const code = String(q.code || '').toUpperCase().replace(/\s/g, '');
  if (!/^ICE-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code)) return {ok:false, err:'FORMAT'};
  const sh = sheet_(T_USERS, H_USERS), rows = sh.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (String(r[C.code-1]) !== code) continue;
    if (status_(r) !== ST_USE) return {ok:false, err:'INVALID'};
    if (expired_(r)) return {ok:false, err:'EXPIRED'};
    const row = i + 1, now = new Date();
    let exp = r[C.exp-1] ? toDate_(r[C.exp-1]) : null;
    if (!r[C.first-1]) {
      exp = new Date(now.getTime() + VALID_DAYS * 864e5);
      sh.getRange(row, C.first, 1, 2).setValues([[fmt_(now), fmt_(exp)]]);
    }
    sh.getRange(row, C.last, 1, 2).setValues([[fmt_(now), (Number(r[C.uses-1]) || 0) + 1]]);
    return {ok:true, id:r[C.id-1], sido:r[C.sido-1], sigungu:String(r[C.sgg-1]).replace(/^'/, ''), dong:String(r[C.dong-1]).replace(/^'/, ''), exp: exp ? fmt_(exp).slice(0, 16) : ''};
  }
  return {ok:false, err:'INVALID'};
}

// ===== 관리자 =====
function adminAuth_(q) {
  const key = PropertiesService.getScriptProperties().getProperty('ADMIN_KEY');
  if (!key) return 'NOKEY';
  const cache = CacheService.getScriptCache(), fails = Number(cache.get('adm_fail') || 0);
  if (fails >= 10) return 'LOCKED';
  if (String(q.key || '').trim().toUpperCase() !== key) { cache.put('adm_fail', String(fails + 1), 900); return 'KEY'; }
  return '';
}

function adminList_(q) {
  const e = adminAuth_(q); if (e) return {ok:false, err:e};
  const rows = sheet_(T_USERS, H_USERS).getDataRange().getValues(), wait = [], done = [];
  let use = 0;
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i], st = status_(r);
    const o = {id:r[C.id-1], at:fmt_(toDate_(r[C.at-1])).slice(0, 16), email:r[C.email-1], place:[r[C.sido-1], r[C.sgg-1], r[C.dong-1]].join(' ').replace(/'/g, ''),
               dep:String(r[C.dep-1] || ''), nick:String(r[C.nick-1] || ''), fee:Number(r[C.fee-1]) || 0, kind:(String(r[C.code-1]) ? '연장' : '신규')};
    if (st === ST_WAIT) wait.push(o);
    else if (st === ST_USE) { use++; if (r[C.paidAt-1]) { o.paidAt = fmt_(toDate_(r[C.paidAt-1])).slice(0, 16); done.push(o); } }
  }
  done.sort((a, b) => a.paidAt < b.paidAt ? 1 : -1);
  return {ok:true, paid:isPaid_(), paidFrom:PAID_FROM_TEXT, price:PRICE, bank:bank_(), wait:wait, done:done.slice(0, 15), total:rows.length - 1, use:use, now:now_()};
}

function adminIssue_(q) {
  const e = adminAuth_(q); if (e) return {ok:false, err:e};
  const sh = sheet_(T_USERS, H_USERS), rows = sh.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (String(r[C.id-1]) !== String(q.id)) continue;
    if (status_(r) !== ST_WAIT) return {ok:false, err:'DONE'};
    const res = issueRow_(sh, rows, i + 1, String(r[C.email-1]), now_(), '입금 확인');
    return {ok:true, id:r[C.id-1], code:res.code, mailed:res.mailed, email:r[C.email-1]};
  }
  return {ok:false, err:'NOT_FOUND'};
}

function adminReject_(q) {
  const e = adminAuth_(q); if (e) return {ok:false, err:e};
  const sh = sheet_(T_USERS, H_USERS), rows = sh.getDataRange().getValues(), why = clean_(q.reason, 100);
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (String(r[C.id-1]) !== String(q.id)) continue;
    if (status_(r) !== ST_WAIT) return {ok:false, err:'DONE'};
    sh.getRange(i + 1, C.st).setValue(ST_NO);
    mail_(String(r[C.email-1]), '이용 신청을 처리하지 못했어요', '이용 신청에 대한 입금을 확인하지 못해 신청을 처리하지 못했어요.' + (why ? '\n\n사유: ' + why : '') + '\n\n입금하셨다면 이 메일에 답장으로 입금 일시와 입금자명을 알려 주세요.');
    return {ok:true};
  }
  return {ok:false, err:'NOT_FOUND'};
}

// 코드를 새로 만들어 이용 시작 상태로 바꾸고 메일로 보냄 (이용 기간은 처음 쓸 때부터 다시 365일)
function issueRow_(sh, rows, row, email, now, why) {
  const r = rows[row - 1], old = String(r[C.code-1] || ''), code = newCode_(rows), paid = why === '입금 확인';
  sh.getRange(row, C.code, 1, 2).setValues([[code, now]]);
  sh.getRange(row, C.st, 1, 6).setValues([[ST_USE, r[C.dep-1] || '', paid ? (Number(r[C.fee-1]) || PRICE) : 0, paid ? now : '', '', '']]);
  if (old) {
    const n = (Number(r[C.cnt-1]) || 0) + 1;
    sh.getRange(row, C.cnt, 1, 2).setValues([[n, String(r[C.hist-1] || '') + (r[C.hist-1] ? '\n' : '') + n + '회 ' + now + ' → ' + code + ' (' + why + ')']]);
    sheet_(T_REISSUE, H_REISSUE).appendRow([now, r[C.id-1], email, old, code, n].map(safe_));
  }
  const mailed = mail_(email, '이용 코드가 나왔어요', (paid ? '입금이 확인됐어요. 고맙습니다.\n\n' : '') + '이용 코드: ' + code +
    '\n\n앱 첫 화면의 "코드로 들어가기"에 이 코드를 넣으면 바로 시작할 수 있어요.\n이용 기간은 코드를 처음 쓴 때부터 ' + VALID_DAYS + '일이에요.');
  return {code:code, mailed:mailed};
}

// ===== 실천 확인 기록 =====
function report_(q) {
  const v = verify_({code:q.code});
  if (!v.ok) return v;
  const acted = q.acted === true, lv = acted ? '' : Math.max(1, Math.min(5, parseInt(q.level, 10) || 0));
  if (!acted && !REASONS[lv]) return {ok:false, err:'LEVEL'};
  sheet_(T_ACT, H_ACT).appendRow([q.at ? clean_(q.at, 25) : now_(), v.id, v.sido, v.sigungu, v.dong,
    clean_(q.context, 20), clean_(q.place, 40), acted ? '했어요' : '못 했어요', lv, acted ? '' : REASONS[lv]].map(safe_));
  return {ok:true};
}

// ===== 결빙 지점 기록 =====
function spot_(q) {
  const v = verify_({code:q.code});
  if (!v.ok) return v;
  const lat = Number(q.lat), lon = Number(q.lon), ok = isFinite(lat) && isFinite(lon) && lat > 32 && lat < 39.5 && lon > 124 && lon < 132.5;
  sheet_(T_SPOT, H_SPOT).appendRow([q.at ? clean_(q.at, 25) : now_(), v.id, v.sido, v.sigungu, v.dong,
    ok ? lat.toFixed(5) : '', ok ? lon.toFixed(5) : '', clean_(q.desc, 80), clean_(q.kind, 20), clean_(q.done, 60),
    ok ? 'https://maps.google.com/?q=' + lat.toFixed(5) + ',' + lon.toFixed(5) : ''].map(safe_));
  return {ok:true};
}

// ===== 도우미 =====
function sheet_(name, head) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) { sh = ss.insertSheet(name); }
  if (sh.getLastRow() === 0) { sh.appendRow(head); sh.setFrozenRows(1); sh.getRange(1, 1, 1, head.length).setFontWeight('bold'); }
  else if (sh.getLastColumn() < head.length) { // 새 열 이름 붙이기
    const from = sh.getLastColumn() + 1;
    sh.getRange(1, from, 1, head.length - from + 1).setValues([head.slice(from - 1)]).setFontWeight('bold');
  }
  return sh;
}
function status_(r) { const s = String(r[C.st-1] || ''); return s || (String(r[C.code-1]) ? ST_USE : ''); }
function expired_(r) {
  const now = Date.now();
  if (r[C.exp-1]) return toDate_(r[C.exp-1]).getTime() < now;
  if (!r[C.first-1] && r[C.codeAt-1]) return toDate_(r[C.codeAt-1]).getTime() + VALID_DAYS * 864e5 < now; // 받고 한 번도 안 쓴 코드
  return false;
}
function admins_() {
  const list = ADMIN_EMAILS.slice();
  try { const me = Session.getEffectiveUser().getEmail(); if (me && list.indexOf(me) < 0) list.push(me); } catch (e) {}
  return list;
}
function newCode_(rows) {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', used = {};
  rows.forEach(r => used[String(r[C.code-1])] = 1);
  let c;
  do {
    let s = '';
    for (let i = 0; i < 8; i++) s += A.charAt(Math.floor(Math.random() * A.length));
    c = 'ICE-' + s.slice(0, 4) + '-' + s.slice(4);
  } while (used[c]);
  return c;
}
function mail_(to, subject, body) {
  if (!SEND_MAIL) return false;
  try {
    if (MailApp.getRemainingDailyQuota() < 1) return false;
    const tail = isPaid_() ? '이용료는 1인 ' + won_(PRICE) + '(부가가치세 포함)이에요.' : '지금은 시범운영 기간이라 무료예요. ' + PAID_FROM_TEXT + '부터 이용료 ' + won_(PRICE) + '(부가가치세 포함)이 있어요.';
    MailApp.sendEmail({to:to, subject:'[' + APP_NAME + '] ' + subject, name:APP_NAME,
      body: body + '\n\n앱 바로가기: ' + APP_URL + '\n\n' + tail + '\n이 메일은 이용 신청을 하신 분께만 보내요.\nKOREA CONTENTS LAB'});
    return true;
  } catch (e) { console.error(e); return false; }
}
function won_(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '원'; }
function toDate_(v) { return v instanceof Date ? v : new Date(String(v).replace(' ', 'T') + '+09:00'); }
function fmt_(d) { return Utilities.formatDate(d, TZ, 'yyyy-MM-dd HH:mm:ss'); }
function normEmail_(s) { s = String(s || '').trim().toLowerCase(); return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s) && s.length <= 120 ? s : ''; }
function clean_(s, max) { return String(s || '').replace(/[\r\n\t]/g, ' ').trim().slice(0, max); }
function safe_(v) { return (typeof v === 'string' && /^[=+\-@]/.test(v)) ? "'" + v : v; }
function now_() { return fmt_(new Date()); }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
