/* 구글 시트 설치 안내 (#/setup): 교회 구글 스프레드시트에 연결하는 일을 처음부터 끝까지 걸음마다 보여 준다.
   붙여 넣을 코드(backend/Code.gs)는 js/backend-code.js 에 그대로 들어 있어, 여기서 바로 복사하거나 파일로 받을 수 있다.
   설정의 "구글 시트 연결" 창과 "구글 시트 설치 안내" 줄이 이 화면으로 보낸다. */
(function () {
  'use strict';
  var U = window.UI, h = U.h, A = window.App;

  // 코드는 이 화면에 들어올 때에만 불러온다 (70KB 쯤)
  var codeWait = null;
  function loadCode() {
    if (window.BACKEND_CODE) return Promise.resolve(window.BACKEND_CODE);
    if (!codeWait) codeWait = new Promise(function (res, rej) {
      var sc = document.createElement('script'); sc.src = 'js/backend-code.js';
      sc.onload = function () { if (window.BACKEND_CODE) res(window.BACKEND_CODE); else { codeWait = null; rej(new Error('코드를 불러오지 못했습니다')); } };
      sc.onerror = function () { codeWait = null; sc.remove(); rej(new Error('코드를 불러오지 못했습니다. 인터넷 연결을 확인하고 다시 눌러 주세요')); };
      document.head.appendChild(sc);
    });
    return codeWait;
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
    var C = window.StoreConfig || { url: '' }, connected = !!C.url && window.STORE_KIND === 'remote';
    var copyMsg = h('p', { class: 'note ok', role: 'status' }), codeBox = h('textarea', { class: 'inp code', readonly: true, rows: '6', 'aria-label': '붙여 넣을 코드', spellcheck: 'false' });
    var copyBtn = h('button', { type: 'button', class: 'btn', onclick: function () {
      copyMsg.className = 'note ok'; copyMsg.textContent = '';
      loadCode().then(function (code) { return copyText(code).then(function () { copyMsg.textContent = '코드를 복사했습니다 (' + code.split('\n').length + '줄). 편집기에 붙여 넣으세요.'; }); })
        .catch(function (e) { copyMsg.className = 'note warn'; copyMsg.textContent = ((e && e.message) || '복사하지 못했습니다') + ' 아래 "코드 직접 보기"에서 전체를 골라 복사하거나, 파일로 받아 주세요.'; });
    } }, '코드 복사하기');
    var saveBtn = h('button', { type: 'button', class: 'btn line', onclick: function () {
      loadCode().then(function (code) {
        var url = URL.createObjectURL(new Blob([code], { type: 'text/plain;charset=utf-8' })), a = h('a', { href: url, download: 'Code.gs' });
        document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
      }, U.oops);
    } }, '코드를 파일로 받기');
    // 들어오자마자 코드를 불러 둔다. 그래야 단추를 누른 그 순간에 복사할 수 있다
    loadCode().then(function (code) { if (ctx.alive()) codeBox.value = code; }, function () {});

    ctx.page({ back: { href: '#/settings', label: '설정으로' }, title: '구글 시트 설치 안내',
      guide: '구글 시트 설치 안내 화면입니다. 교회에서 한 분만 하면 되는 일이고, 이십 분에서 삼십 분쯤 걸립니다. 아홉 걸음입니다. ' +
        '하나, 교회 구글 계정으로 빈 스프레드시트를 만듭니다. 둘, 확장 프로그램 메뉴에서 앱스 스크립트를 엽니다. 셋, 이 화면의 코드 복사하기 단추로 코드를 복사해 붙여 넣고 저장합니다. ' +
        '넷, 셋업을 한 번 실행하고 권한을 허용합니다. 다섯, 교회 코드를 넣습니다. 여섯, 셀프 체크로 잘 붙었는지 확인합니다. 일곱, 웹 앱으로 배포하고 주소를 복사합니다. ' +
        '여덟, 이 앱의 구글 시트 연결에 주소를 붙여 넣습니다. 아홉, 이름을 넣어 보고 시트에 줄이 생기는지 확인합니다. 걸음마다 자세한 설명이 화면에 있습니다.',
      body: [
        h('p', { class: 'lead' }, '교회에서 한 분만 해 두면 됩니다.', h('small', null, '20~30분쯤 걸립니다. 휴대폰보다 컴퓨터에서 하는 것이 편합니다.')),
        connected ? note('이 기기는 이미 교회 구글 시트에 연결되어 있습니다. 새로 설치할 때만 아래를 따라 하세요.', 'box') : null,
        h('div', { class: 'stack' },
          step(0, '시작하기 전에', [
            ul(['어느 구글 계정으로 할지 먼저 정합니다. 이 계정의 드라이브에 모든 기도 내용과 음성이 쌓입니다. 개인 계정보다 ', b('교회에서 관리하는 계정'), '을 권합니다.'],
               '구글 화면의 메뉴 이름은 조금씩 바뀌기도 합니다. 아래 이름과 똑같지 않으면 비슷한 것을 찾아 주세요.')], 'fin'),

          step(1, '빈 스프레드시트 만들기', [
            ol(['정한 계정으로 구글 스프레드시트에 들어가 ', b('빈 스프레드시트'), '를 만듭니다.'],
               ['왼쪽 위 제목을 "함께 기도해요 자료"처럼 알아보기 쉽게 바꿉니다.'],
               '시트 안에는 아무것도 적지 않습니다. 탭은 4번에서 저절로 만들어집니다.'),
            h('a', { class: 'btn line', href: 'https://sheets.new', target: '_blank', rel: 'noopener' }, '새 스프레드시트 열기 (새 창)')]),

          step(2, 'Apps Script 열기', [
            ol(['스프레드시트 위쪽 메뉴에서 ', b('확장 프로그램 > Apps Script'), ' 를 누릅니다. 새 창에 코드 편집기가 열립니다.'],
               '꼭 이 메뉴로 엽니다. 그래야 코드가 이 스프레드시트에 붙습니다.')]),

          step(3, '코드 붙여 넣기', [
            ol('아래 "코드 복사하기"를 누릅니다.',
               ['편집기에 처음부터 들어 있는 글(function myFunction …)을 ', b('모두 지웁니다.')],
               '복사한 코드를 붙여 넣습니다.',
               '저장합니다. 디스크 모양 단추, 또는 Ctrl+S (맥은 ⌘+S).',
               '왼쪽 위 "제목 없는 프로젝트"를 "함께 기도해요"로 바꿔 두면 나중에 찾기 쉽습니다.'),
            copyBtn, copyMsg, saveBtn,
            h('details', { class: 'more' }, h('summary', null, '코드 직접 보기'), codeBox)]),

          step(4, 'setup 실행하기 (처음 한 번)', [
            ol(['편집기 위쪽 ', b('실행'), ' 단추 옆의 함수 고르는 칸에서 ', b('setup'), ' 을 고르고 ', b('실행'), '을 누릅니다.'],
               ['처음에는 권한을 묻습니다. ', b('권한 검토'), '를 누르고 정한 계정을 고릅니다.'],
               ['"Google에서 확인하지 않은 앱"이라는 경고가 나올 수 있습니다. 내가 방금 붙여 넣은 코드라서 나오는 것입니다. ', b('고급 > \'함께 기도해요\'(으)로 이동'), '을 누른 뒤 ', b('허용'), '합니다.'],
               ['아래쪽 실행 로그에 ', b('함께 기도해요 준비 끝'), '이 나오면 된 것입니다.']),
            note('허용하는 것은 스프레드시트 읽고 쓰기, 드라이브에 파일 만들고 읽기입니다. 스프레드시트에 탭 14개가 생기고, 드라이브에 "함께 기도해요 음성" 폴더가 생깁니다. setup 은 다시 실행해도 자료를 지우지 않습니다.')]),

          step(5, '교회 코드 넣기', [
            note('교회 코드는 목사님 기능(교회 모임, 짧은 설교, 교회 기도 주제)을 켤 때 넣는 비밀 글입니다.'),
            ol(['편집기 왼쪽의 톱니바퀴(', b('프로젝트 설정'), ')를 누릅니다.'],
               ['맨 아래 ', b('스크립트 속성'), '에서 ', b('스크립트 속성 추가'), '를 누릅니다.'],
               ['속성에 ', b('CHURCH_CODE'), ', 값에 정한 코드를 넣고 ', b('스크립트 속성 저장'), '을 누릅니다.']),
            ul('코드는 길고 짐작하기 어렵게 정합니다. 0000 이나 교회 이름처럼 쉬운 것은 피합니다.',
               '이 코드를 스프레드시트나 앱 파일에 적지 않습니다.',
               '같은 자리에 보이는 AUDIO_FOLDER_ID, SHEET_ID 는 건드리지 않습니다.')]),

          step(6, '잘 붙었는지 확인하기', [
            ol(['4번과 같은 방법으로 이번에는 ', b('selfCheck'), ' 를 골라 ', b('실행'), '합니다.'],
               ['실행 로그의 여섯 줄이 모두 ', b('통과'), '로 시작하면 됩니다.']),
            note('"실패"가 한 줄이라도 있으면 그 줄을 그대로 복사해 앱을 만든 쪽에 알려 주세요.')]),

          step(7, '웹 앱으로 배포하기', [
            ol(['편집기 오른쪽 위 ', b('배포 > 새 배포'), '를 누릅니다.'],
               ['"유형 선택" 옆 톱니바퀴를 눌러 ', b('웹 앱'), '을 고릅니다.'],
               ['"다음 사용자 인증 정보로 실행"은 ', b('나'), ', "액세스 권한이 있는 사용자"는 ', b('모든 사용자'), '로 정합니다.'],
               [b('배포'), '를 누르면 ', b('웹 앱 URL'), '이 나옵니다. /exec 로 끝나는 주소입니다. ', b('복사'), '해 둡니다.']),
            note('"Google 계정이 있는 모든 사용자"가 아니라 "모든 사용자"입니다. 다른 것을 고르면 앱이 자료를 받지 못합니다. 교회나 학교에서 받은 계정은 관리자가 "모든 사용자"를 막아 두었을 수 있습니다.', 'box')]),

          step(8, '앱에 주소 넣기', [
            ol('아래 "주소 넣으러 가기"를 누릅니다.',
               ['복사한 주소를 붙여 넣고 ', b('연결 확인하기'), '를 누릅니다.'],
               ['"연결됐습니다"가 나오면 ', b('이 주소로 저장하기'), '를 누릅니다. 화면이 새로 열립니다.']),
            h('button', { type: 'button', class: 'btn', onclick: function () { if (window.Views && Views.openSheetSetup) Views.openSheetSetup(); } }, '주소 넣으러 가기'),
            note('여기서 넣은 주소는 이 기기 하나에만 적용됩니다. 모든 교인에게 한꺼번에 적용하려면, 앱을 올리는 분이 앱 파일 js/config.js 의 apiUrl 에 이 주소를 넣어 다시 올려야 합니다.')]),

          step(9, '되는지 확인하기', [
            ol(['복사한 주소를 브라우저 주소창에 붙여 넣어 봅니다. ', b('함께 기도해요 창구가 켜져 있습니다'), ' 한 줄이 나오면 켜진 것입니다.'],
               ['앱에서 이름을 넣습니다. 스프레드시트의 ', b('Users'), ' 탭에 줄이 하나 생기면 화면과 시트가 이어진 것입니다.'],
               ['기도방을 하나 만듭니다. ', b('Rooms'), ' 탭에 줄이 생깁니다.'],
               '기기 두 대로 열어, 한 대로 만든 기도 시간이 다른 한 대에 보이는지 봅니다.'),
            note('앱에서 "서버의 답을 읽지 못했습니다"가 나오면 7번의 "모든 사용자"와 주소가 /exec 로 끝나는지를 다시 확인합니다. "스프레드시트 준비가 끝나지 않았습니다"가 나오면 4번 setup 을 실행합니다.')])),

        U.sec('코드를 고친 뒤에는'),
        h('section', { class: 'card stack' },
          note('편집기에서 코드를 고치고 저장만 해서는 앱에 적용되지 않습니다.'),
          ol([b('배포 > 배포 관리'), '를 누릅니다.'],
             '지금 쓰는 배포 옆의 연필(수정)을 누릅니다.',
             ['버전을 ', b('새 버전'), '으로 바꾸고 ', b('배포'), '를 누릅니다. 주소는 그대로입니다.']),
          note('"새 배포"를 누르면 주소가 새로 생겨 8번을 다시 해야 합니다. 새 코드에 탭이 늘었으면 setup 도 한 번 더 실행합니다.')),

        U.sec('꼭 지킬 것'),
        h('section', { class: 'card' }, ul(
          ['스프레드시트와 "함께 기도해요 음성" 폴더를 ', b('다른 사람과 공유하지 않습니다.'), ' 건강, 가정 같은 민감한 기도 내용과, 이름을 가리고 올린 사람이 누구인지까지 들어 있습니다.'],
          'Users 탭의 token 열은 비밀번호와 같습니다. 화면을 찍어 올릴 때 조심합니다.',
          '들어오는 방법을 "누구나"로 만든 방은 앱 주소를 아는 누구나 등록해서 볼 수 있습니다. 교인만 보게 하려면 "초대 코드"로 만듭니다.',
          '탭 이름과 맨 윗줄의 이름은 바꾸지 않습니다. 줄을 지우거나 정렬하는 일은 아무도 앱을 쓰지 않는 시간에 합니다.'))
      ] });
  });
})();
