/**
 * 우리 동네 살얼음 수호대 · 이용신청 자동 처리 서버 (Google Apps Script)
 *
 * 하는 일
 *  - 이용 신청: 이메일 + 거주 지역(동)을 받아 이용 코드를 바로 만들고, 시트에 적고, 메일로 보냄
 *  - 코드 재발급: 새 코드를 만들고, 이전 코드는 못 쓰게 하고, 재발급 일시와 코드를 신청자별로 누적 기록
 *  - 코드 확인: 앱을 열 때 코드가 맞는지 확인
 *  - 결빙 지점: 배달·택배 기사 등이 본 결빙 위치와 한 조치(뿌림·표시·신고)를 기록
 *  - 실천 확인: 게임 뒤 "조치했나요?" 응답과 안 한 이유(1~5단계)를 기록
 *
 * 설치: 이 코드를 「살얼음 수호대 이용신청 집계」 시트의 확장 프로그램 > Apps Script 에 붙여 넣고,
 *       setup 함수를 한 번 실행해 권한을 허용한 뒤, 웹 앱으로 배포하세요. (설치 안내 참고)
 */

// ===== 설정 =====
const APP_NAME = '우리 동네 살얼음 수호대';
const APP_URL = '';            // 앱 주소를 넣으면 안내 메일에 링크가 들어가요 (예: https://내주소.github.io/icewatch/)
const SEND_MAIL = true;        // 코드 안내 메일 보내기
const REISSUE_WAIT_SEC = 60;   // 같은 이메일로 재발급을 다시 받으려면 기다려야 하는 시간(초)

const TZ = 'Asia/Seoul';
const T_USERS = '신청자', T_REISSUE = '재발급기록', T_ACT = '실천확인', T_SPOT = '결빙지점';
const H_USERS = ['신청번호','신청일시','이메일','시도','시군구','읍면동','연령구분','개인정보 동의일시','현재 이용코드','코드 발급일시','재발급 횟수','재발급 이력(누적)','마지막 이용일시','이용 확인 횟수'];
const H_REISSUE = ['재발급일시','신청번호','이메일','이전 코드','새 코드','누적 재발급 횟수'];
const H_ACT = ['응답일시','신청번호','시도','시군구','읍면동','확인 시점','장소','조치 여부','안 한 이유 단계','안 한 이유'];
const H_SPOT = ['기록일시','신청번호','시도','시군구','읍면동','위도','경도','위치 설명','장소 유형','한 조치','지도 보기'];
const REASONS = {1:'문제가 이미 해결돼 있었어요',2:'위험이 작아서 조치할 필요가 없었어요',3:'시간이 없거나 바빴어요',4:'필요한 물건이나 방법이 없었어요',5:'내가 할 수 없는 규모였어요'};
const SIDO = ['서울특별시','부산광역시','대구광역시','인천광역시','광주광역시','대전광역시','울산광역시','세종특별자치시','경기도','강원특별자치도','충청북도','충청남도','전북특별자치도','전라남도','경상북도','경상남도','제주특별자치도'];

// 열 번호 (1부터)
const C = {id:1,at:2,email:3,sido:4,sgg:5,dong:6,age:7,agree:8,code:9,codeAt:10,cnt:11,hist:12,last:13,uses:14};

// ===== 처음 한 번 실행 =====
function setup() {
  sheet_(T_USERS, H_USERS); sheet_(T_REISSUE, H_REISSUE); sheet_(T_ACT, H_ACT); sheet_(T_SPOT, H_SPOT);
  SpreadsheetApp.getActiveSpreadsheet().setSpreadsheetTimeZone(TZ);
  if (SEND_MAIL) MailApp.getRemainingDailyQuota(); // 메일 권한 요청
  Logger.log('준비 끝. 이제 배포 > 새 배포 > 웹 앱으로 배포하세요.');
}

// ===== 요청 받기 =====
function doGet() { return out_({ok:true, msg: APP_NAME + ' 서버가 작동 중이에요.'}); }

function doPost(e) {
  let q;
  try { q = JSON.parse(e.postData.contents); } catch (err) { return out_({ok:false, err:'BAD_REQUEST'}); }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return out_({ok:false, err:'BUSY'});
  try {
    switch (q.action) {
      case 'apply':   return out_(apply_(q));
      case 'reissue': return out_(reissue_(q));
      case 'verify':  return out_(verify_(q));
      case 'report':  return out_(report_(q));
      case 'spot':    return out_(spot_(q));
      default:        return out_({ok:false, err:'UNKNOWN'});
    }
  } catch (err) {
    console.error(err);
    return out_({ok:false, err:'SERVER'});
  } finally { lock.releaseLock(); }
}

// ===== 이용 신청 =====
function apply_(q) {
  const email = normEmail_(q.email), sido = clean_(q.sido, 20), sgg = clean_(q.sigungu, 30), dong = clean_(q.dong, 30);
  if (!email) return {ok:false, err:'EMAIL'};
  if (SIDO.indexOf(sido) < 0 || !sgg || !dong) return {ok:false, err:'REGION'};
  if (q.agree !== true) return {ok:false, err:'AGREE'};
  const age = q.under14 ? '만 14세 미만(보호자 동의)' : '만 14세 이상';
  if (q.under14 && q.guardian !== true) return {ok:false, err:'GUARDIAN'};

  const sh = sheet_(T_USERS, H_USERS), rows = sh.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) if (String(rows[i][C.email-1]).toLowerCase() === email) return {ok:false, err:'EXISTS'};

  const now = now_(), code = newCode_(rows), id = 'S' + String(rows.length).padStart(6, '0');
  sh.appendRow([id, now, email, sido, sgg, dong, age, now, code, now, 0, '', '', 0].map(safe_));
  const mailed = mail_(email, '이용 코드가 나왔어요', '이용 신청이 끝났어요.\n\n이용 코드: ' + code + '\n\n앱 첫 화면의 "코드로 들어가기"에 이 코드를 넣으면 바로 시작할 수 있어요.');
  return {ok:true, code:code, id:id, sido:sido, sigungu:sgg, dong:dong, mailed:mailed};
}

// ===== 코드 재발급 =====
function reissue_(q) {
  const email = normEmail_(q.email), dong = clean_(q.dong, 30);
  if (!email || !dong) return {ok:false, err:'INPUT'};
  const cache = CacheService.getScriptCache(), ck = 'r_' + Utilities.base64EncodeWebSafe(email);
  if (cache.get(ck)) return {ok:false, err:'WAIT', wait:REISSUE_WAIT_SEC};

  const sh = sheet_(T_USERS, H_USERS), rows = sh.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (String(r[C.email-1]).toLowerCase() !== email) continue;
    if (String(r[C.dong-1]).replace(/^'/, '').trim() !== dong) return {ok:false, err:'NOT_FOUND'}; // 이메일이 있는지 없는지 드러나지 않게 같은 답
    const now = now_(), old = String(r[C.code-1]), code = newCode_(rows), n = (Number(r[C.cnt-1]) || 0) + 1;
    const hist = (String(r[C.hist-1] || '') + (r[C.hist-1] ? '\n' : '') + n + '회 ' + now + ' → ' + code);
    const row = i + 1;
    sh.getRange(row, C.code, 1, 4).setValues([[code, now, n, hist]]);
    sheet_(T_REISSUE, H_REISSUE).appendRow([now, r[C.id-1], email, old, code, n].map(safe_));
    cache.put(ck, '1', REISSUE_WAIT_SEC);
    const mailed = mail_(email, '새 이용 코드가 나왔어요', '코드 재발급 신청을 받았어요.\n\n새 이용 코드: ' + code + '\n\n이전 코드는 이제 쓸 수 없어요. 직접 신청하지 않았다면 이 메일에 답장해 알려 주세요.');
    return {ok:true, code:code, id:r[C.id-1], sido:r[C.sido-1], sigungu:r[C.sgg-1], dong:dong, count:n, mailed:mailed};
  }
  return {ok:false, err:'NOT_FOUND'};
}

// ===== 코드 확인 =====
function verify_(q) {
  const code = String(q.code || '').toUpperCase().replace(/\s/g, '');
  if (!/^ICE-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code)) return {ok:false, err:'FORMAT'};
  const sh = sheet_(T_USERS, H_USERS), rows = sh.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][C.code-1]) !== code) continue;
    sh.getRange(i + 1, C.last, 1, 2).setValues([[now_(), (Number(rows[i][C.uses-1]) || 0) + 1]]);
    const r = rows[i];
    return {ok:true, id:r[C.id-1], sido:r[C.sido-1], sigungu:String(r[C.sgg-1]).replace(/^'/, ''), dong:String(r[C.dong-1]).replace(/^'/, '')};
  }
  return {ok:false, err:'INVALID'};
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
  return sh;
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
    MailApp.sendEmail({to:to, subject:'[' + APP_NAME + '] ' + subject, name:APP_NAME,
      body: body + (APP_URL ? '\n\n앱 바로가기: ' + APP_URL : '') + '\n\n이용은 무료예요. 이 메일은 이용 신청을 하신 분께만 보내요.'});
    return true;
  } catch (e) { console.error(e); return false; }
}
function normEmail_(s) { s = String(s || '').trim().toLowerCase(); return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s) && s.length <= 120 ? s : ''; }
function clean_(s, max) { return String(s || '').replace(/[\r\n\t]/g, ' ').trim().slice(0, max); }
function safe_(v) { return (typeof v === 'string' && /^[=+\-@]/.test(v)) ? "'" + v : v; } // 수식 끼워 넣기 방지
function now_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss'); }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
