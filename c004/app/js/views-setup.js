/* 파이어베이스 설치 안내 (#/setup): 교회의 파이어베이스 프로젝트를 만들어 이 앱에 연결하는 일을 처음부터 끝까지 걸음마다 보여 준다.
   붙여 넣을 규칙(backend-firebase/firestore.rules)은 js/firebase-rules.js 에 그대로 들어 있어, 여기서 바로 복사하거나 파일로 받을 수 있다.
   설정의 "파이어베이스 연결" 창과 "파이어베이스 설치 안내" 줄이 이 화면으로 보낸다.
   콘솔의 메뉴 이름은 2026년 11월의 공식 문서에 맞췄다. 한국어 화면의 이름은 문서와 다를 수 있어 영어 이름을 함께 적었다. */
(function () {
  'use strict';
  var U = window.UI, h = U.h, A = window.App;

  // 규칙은 이 화면에 들어올 때에만 불러온다 (20KB 쯤)
  var rulesWait = null;
  function loadRules() {
    if (window.FIREBASE_RULES) return Promise.resolve(window.FIREBASE_RULES);
    if (!rulesWait) rulesWait = new Promise(function (res, rej) {
      var sc = document.createElement('script'); sc.src = 'js/firebase-rules.js';
      sc.onload = function () { if (window.FIREBASE_RULES) res(window.FIREBASE_RULES); else { rulesWait = null; rej(new Error('규칙을 불러오지 못했습니다')); } };
      sc.onerror = function () { rulesWait = null; sc.remove(); rej(new Error('규칙을 불러오지 못했습니다. 인터넷 연결을 확인하고 다시 눌러 주세요')); };
      document.head.appendChild(sc);
    });
    return rulesWait;
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).catch(function () { return oldCopy(text); });
    return oldCopy(text);
  }
  function oldCopy(text) {   // 클립보드 기능이 막힌 브라우저를 위한 옛 방법
    return new Promise(function (res, rej) {
      var ta = h('textarea', { 'aria-hidden': 'true', style: 'position:fixed;left:-999px;top:0;opacity:0' }); ta.value = text;
      document.body.appendChild(ta); ta.focus(); ta.select();
      var ok = false; try { ok = document.execCommand('copy'); } catch (e) {}
      ta.remove(); ok ? res() : rej(new Error('복사하지 못했습니다'));
    });
  }

  function step(n, title, kids, cls) {
    return h('section', { class: 'card task ' + (cls || '') },
      h('div', { class: 'head' }, h('span', { class: 'num' + (n ? '' : ' soft'), 'aria-hidden': 'true' }, n || '!'), h('div', null, h('h2', null, title))),
      kids);
  }
  function ol() { return h('ol', { class: 'howto' }, Array.prototype.map.call(arguments, function (t) { return h('li', null, h('span', null, t)); })); }
  function ul() { return h('ul', { class: 'bullets' }, Array.prototype.map.call(arguments, function (t) { return h('li', null, t); })); }
  function note(t, cls) { return h('p', { class: 'note' + (cls ? ' ' + cls : '') }, t); }
  function b(t) { return h('b', null, t); }

  A.route(/^\/setup$/, function (ctx) {
    var connected = window.STORE_KIND === 'firebase';
    var copyMsg = h('p', { class: 'note ok', role: 'status' }), codeBox = h('textarea', { class: 'inp code', readonly: true, rows: '6', 'aria-label': '붙여 넣을 규칙', spellcheck: 'false' });
    var copyBtn = h('button', { type: 'button', class: 'btn', onclick: function () {
      copyMsg.className = 'note ok'; copyMsg.textContent = '';
      loadRules().then(function (code) { return copyText(code).then(function () { copyMsg.textContent = '규칙을 복사했습니다 (' + code.split('\n').length + '줄). 콘솔의 규칙 편집기에 붙여 넣으세요.'; }); })
        .catch(function (e) { copyMsg.className = 'note warn'; copyMsg.textContent = ((e && e.message) || '복사하지 못했습니다') + ' 아래 "규칙 직접 보기"에서 전체를 골라 복사하거나, 파일로 받아 주세요.'; });
    } }, '규칙 복사하기');
    var saveBtn = h('button', { type: 'button', class: 'btn line', onclick: function () {
      loadRules().then(function (code) {
        var url = URL.createObjectURL(new Blob([code], { type: 'text/plain;charset=utf-8' })), a = h('a', { href: url, download: 'firestore.rules' });
        document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
      }, U.oops);
    } }, '규칙을 파일로 받기');
    // 들어오자마자 규칙을 불러 둔다. 그래야 단추를 누른 그 순간에 복사할 수 있다
    loadRules().then(function (code) { if (ctx.alive()) codeBox.value = code; }, function () {});

    ctx.page({ back: { href: '#/settings', label: '설정으로' }, title: '파이어베이스 설치 안내',
      guide: '파이어베이스 설치 안내 화면입니다. 교회에서 한 분만 하면 되는 일이고, 이십 분쯤 걸립니다. 돈은 들지 않습니다. 여덟 걸음입니다. ' +
        '하나, 교회 구글 계정으로 파이어베이스 콘솔에 들어가 프로젝트를 만듭니다. 둘, 웹 앱을 추가하고 설정값을 복사합니다. 셋, 인증 메뉴에서 익명 로그인을 켭니다. ' +
        '넷, 파이어스토어 데이터베이스를 서울 위치, 프로덕션 모드로 만듭니다. 다섯, 이 화면의 규칙 복사하기 단추로 규칙을 복사해 규칙 탭에 붙여 넣고 게시합니다. ' +
        '여섯, 교회 코드를 넣습니다. 일곱, 이 앱의 파이어베이스 연결에 설정값을 붙여 넣습니다. 여덟, 이름을 넣어 보고 콘솔에 자료가 생기는지 확인합니다. 걸음마다 자세한 설명이 화면에 있습니다.',
      body: [
        h('p', { class: 'lead' }, '교회에서 한 분만 해 두면 됩니다.', h('small', null, '20분쯤 걸립니다. 돈은 들지 않습니다. 휴대폰보다 컴퓨터에서 하는 것이 편합니다.')),
        connected ? note('이 기기는 이미 파이어베이스에 연결되어 있습니다. 새로 설치할 때만 아래를 따라 하세요.', 'box') : null,
        h('div', { class: 'stack' },
          step(0, '시작하기 전에', [
            ul(['어느 구글 계정으로 할지 먼저 정합니다. 이 계정이 모든 기도 내용을 맡습니다. 개인 계정보다 ', b('교회에서 관리하는 계정'), '을 권합니다.'],
               ['무료 요금제(', b('Spark'), ')로 합니다. 카드나 결제 정보를 넣으라는 화면이 나오면 넣지 않고 지나갑니다.'],
               '파이어베이스 화면의 메뉴 이름은 가끔 바뀌고, 한국어 화면과 영어 화면이 다르게 적혀 있기도 합니다. 아래 이름과 똑같지 않으면 비슷한 것을 찾아 주세요. 괄호 안은 영어 화면의 이름입니다.')], 'fin'),

          step(1, '프로젝트 만들기', [
            ol(['정한 계정으로 파이어베이스 콘솔에 들어갑니다.'],
               ['새 프로젝트를 만드는 단추를 누릅니다. ', b('프로젝트 만들기'), ' 또는 ', b('프로젝트 추가'), ' (Create a project, Add project) 같은 이름입니다.'],
               ['프로젝트 이름에 "함께 기도해요"처럼 알아보기 쉬운 이름을 넣고 ', b('계속'), ' (Continue) 을 누릅니다.'],
               'AI 지원(Gemini)과 Google 애널리틱스를 켤지 묻는 화면이 나옵니다. 둘 다 없어도 되니 끄고 넘어갑니다.',
               [b('프로젝트 만들기'), ' (Create project) 를 누르고 잠시 기다립니다.']),
            h('a', { class: 'btn line', href: 'https://console.firebase.google.com/', target: '_blank', rel: 'noopener' }, '파이어베이스 콘솔 열기 (새 창)')]),

          step(2, '웹 앱 추가하고 설정값 복사하기', [
            ol(['프로젝트 첫 화면 가운데의 ', b('웹'), ' 그림(', b('</>'), ' 모양)을 누릅니다. 그림이 안 보이면 ', b('앱 추가'), ' (Add app) 를 누른 뒤 웹을 고릅니다.'],
               ['앱 닉네임에 "함께 기도해요"를 넣고 ', b('앱 등록'), ' (Register app) 을 누릅니다. 호스팅을 함께 설정하겠느냐는 칸이 보이면 체크하지 않습니다.'],
               ['화면에 ', b('const firebaseConfig = { … };'), ' 로 시작하는 글이 나옵니다. ', b('{ 부터 } 까지'), ' 복사해 메모장에 붙여 둡니다. 7번에서 씁니다.']),
            note('이 설정값은 비밀번호가 아닙니다. 앱 주소를 아는 사람은 누구나 볼 수 있는 값이고, 누가 무엇을 읽고 쓸 수 있는지는 5번의 규칙이 정합니다.'),
            note('나중에 다시 보려면: 왼쪽 위 톱니바퀴 > 프로젝트 설정(Project settings) > 내 앱(Your apps) 에서 앱을 고르고 "구성"(Config) 을 고릅니다.')]),

          step(3, '익명 로그인 켜기', [
            note('이 앱에는 가입이나 비밀번호가 없습니다. 대신 기기마다 이름 없는 표식을 하나씩 받는데, 그것이 "익명 로그인"입니다.'),
            ol(['왼쪽 메뉴에서 ', b('Authentication'), ' (인증) 을 찾아 누릅니다. 영어 화면에서는 ', b('Security'), ' 묶음 안에, 한국어 화면에서는 "빌드" 또는 "보안" 묶음 안에 있습니다.'],
               ['처음이면 ', b('시작하기'), ' (Get started) 를 누릅니다.'],
               [b('로그인 방법'), ' (Sign-in method) 탭에서 ', b('익명'), ' (Anonymous) 을 누릅니다.'],
               [b('사용 설정'), ' (Enable) 을 켜고 ', b('저장'), ' (Save) 을 누릅니다.'])]),

          step(4, 'Firestore 데이터베이스 만들기', [
            ol(['왼쪽 메뉴에서 ', b('Firestore'), ' (Firestore 데이터베이스) 를 찾아 누릅니다. 영어 화면에서는 ', b('Databases & Storage'), ' 묶음 안에, 한국어 화면에서는 "빌드" 또는 "데이터베이스" 묶음 안에 있습니다.'],
               [b('데이터베이스 만들기'), ' (Create database) 를 누릅니다.'],
               ['버전을 묻는 화면이 나오면 ', b('Standard'), ' 를 고릅니다. 데이터베이스 ID 는 고치지 않고 ', b('(default)'), ' 그대로 둡니다.'],
               ['위치는 ', b('asia-northeast3 (서울)'), ' 을 고릅니다. 한 번 정하면 바꿀 수 없습니다.'],
               [b('프로덕션 모드'), ' (Production mode) 를 고르고 ', b('만들기'), ' (Create) 를 누릅니다.']),
            note('"테스트 모드"를 고르면 한동안 누구나 모든 자료를 읽고 고칠 수 있게 됩니다. 꼭 프로덕션 모드로 만듭니다. 이름이 비슷한 "Realtime Database"는 다른 것이니 누르지 않습니다.', 'box')]),

          step(5, '규칙 붙여 넣고 게시하기', [
            note('규칙은 누가 무엇을 읽고 쓸 수 있는지 정하는 글입니다. 이 앱에는 서버가 따로 없어서, 이 규칙이 자료를 지키는 전부입니다.'),
            ol('아래 "규칙 복사하기"를 누릅니다.',
               ['Firestore 화면 위쪽의 ', b('규칙'), ' (Rules) 탭을 누릅니다.'],
               ['편집기에 들어 있는 글을 ', b('모두 지우고'), ', 복사한 규칙을 붙여 넣습니다.'],
               [b('게시'), ' (Publish) 를 누릅니다. 1분쯤 지나면 적용됩니다. 길면 10분까지 걸립니다.']),
            copyBtn, copyMsg, saveBtn,
            h('details', { class: 'more' }, h('summary', null, '규칙 직접 보기'), codeBox)]),

          step(6, '교회 코드 넣기', [
            note('교회 코드는 목사님 기능(교회 모임, 짧은 설교, 교회 기도 주제)을 켤 때 넣는 비밀 글입니다. 콘솔에서 손으로 한 번 적어 둡니다.'),
            ol(['Firestore 화면의 ', b('데이터'), ' (Data) 탭에서 ', b('컬렉션 추가'), ' 또는 ', b('컬렉션 시작'), ' (Add collection, Start collection) 을 누릅니다.'],
               ['컬렉션 이름(ID)에 ', b('secret'), ' 을 넣고 ', b('다음'), ' (Next) 을 누릅니다.'],
               ['문서 ID 에 ', b('church'), ' 를 넣습니다. "자동 ID"는 누르지 않습니다.'],
               ['필드 이름에 ', b('code'), ', 유형은 ', b('string'), ' (문자열), 값에 정한 코드를 넣고 ', b('저장'), ' (Save) 을 누릅니다.']),
            ul('이름은 소문자로 정확히 secret, church, code 입니다. 한 글자라도 다르면 목사님 기능이 켜지지 않습니다.',
               '코드는 길고 짐작하기 어렵게 정합니다. 0000 이나 교회 이름처럼 쉬운 것은 피합니다. 여러 번 틀려도 막아 주는 장치가 없습니다.',
               '이 문서는 규칙 때문에 앱에서는 아무도 읽지 못합니다. 콘솔에 들어올 수 있는 사람만 봅니다.',
               '코드를 바꾸려면 같은 자리에서 값만 고칩니다. 이미 목사님이 된 사람은 그대로입니다.')]),

          step(7, '앱에 설정값 넣기', [
            ol('아래 "설정값 넣으러 가기"를 누릅니다.',
               ['2번에서 복사해 둔 글을 붙여 넣고 ', b('연결 확인하기'), '를 누릅니다.'],
               ['"연결됐습니다"가 나오면 ', b('이 설정으로 저장하기'), '를 누릅니다. 화면이 새로 열립니다.']),
            h('button', { type: 'button', class: 'btn', onclick: function () { if (window.Views && Views.openFirebaseSetup) Views.openFirebaseSetup(); } }, '설정값 넣으러 가기'),
            note('여기서 넣은 설정은 이 기기 하나에만 적용됩니다. 모든 교인에게 한꺼번에 적용하려면, 앱을 올리는 분이 앱 파일 js/config.js 의 firebase 에 이 설정값을 넣어 다시 올려야 합니다.')]),

          step(8, '되는지 확인하기', [
            ol(['앱에서 이름을 넣습니다. 콘솔의 Authentication > ', b('사용자'), ' (Users) 탭에 "익명" 한 줄이, Firestore 데이터 탭에 ', b('users'), ' 가 생기면 이어진 것입니다.'],
               ['기도방을 하나 만듭니다. ', b('rooms'), ' 가 생깁니다.'],
               '설정의 "교회 코드로 켜기"에 6번의 코드를 넣어 목사님 기능이 켜지는지 봅니다.',
               '기기 두 대로 열어 같은 방에 등록하고 기도 시간을 엽니다. 방장이 "다음"을 누르면 다른 기기의 화면이 바로 넘어가는지 봅니다.'),
            note('"익명 로그인이 꺼져 있습니다"가 나오면 3번을, "규칙이 아직 게시되지 않았습니다"가 나오면 5번을, "교회 코드가 맞지 않습니다"가 나오면 6번의 이름 세 가지(secret, church, code)를 다시 확인합니다.')])),

        U.sec('무료로 쓸 수 있는 양'),
        h('section', { class: 'card' }, ul(
          '하루에 읽기 5만 번, 쓰기 2만 번, 지우기 2만 번, 저장은 모두 합쳐 1GiB 까지 무료입니다.',
          '하루치를 다 쓰면 그날은 앱이 자료를 받지 못하고, 다음 날(한국 시간으로 오후 네다섯 시쯤) 다시 됩니다. 돈이 나가지는 않습니다.',
          '낭독과 설교 음성도 같은 곳에 담습니다. 음성 하나는 5MB 까지입니다. 긴 설교는 유튜브 주소로 올리는 편이 좋습니다.')),

        U.sec('규칙을 고친 뒤에는'),
        h('section', { class: 'card stack' },
          note('앱이 새 판으로 바뀌면서 규칙도 바뀌었다면, 5번을 한 번 더 합니다. 새 규칙을 복사해 규칙 탭에 붙여 넣고 게시합니다. 자료는 그대로 남습니다.')),

        U.sec('꼭 지킬 것'),
        h('section', { class: 'card' }, ul(
          ['파이어베이스 콘솔에 들어올 수 있는 사람을 ', b('함부로 늘리지 않습니다.'), ' 콘솔에서는 건강, 가정 같은 민감한 기도 내용이 모두 보이고, 이름을 가리고 올린 사람이 누구인지도 찾아볼 수 있습니다.'],
          '규칙을 "테스트 모드"나 "모두 허용"으로 바꾸지 않습니다. 잠깐이라도 바꾸면 그동안 누구나 모든 자료를 읽을 수 있습니다.',
          '들어오는 방법을 "누구나"로 만든 방은 앱 주소를 아는 누구나 등록해서 볼 수 있습니다. 교인만 보게 하려면 "초대 코드"로 만듭니다.',
          'Firestore 데이터 탭에서 문서를 손으로 고치거나 지우는 일은 아무도 앱을 쓰지 않는 시간에 합니다. secret 말고는 손댈 일이 거의 없습니다.'))
      ] });
  });
})();
