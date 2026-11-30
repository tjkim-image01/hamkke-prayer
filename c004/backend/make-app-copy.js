/* Code.gs 를 앱 안에서 복사할 수 있게 app/js/backend-code.js 로 옮겨 적는다.
   앱의 "구글 시트 설치 안내" 화면(#/setup)이 이 파일을 불러 "코드 복사하기"에 쓴다.
   Code.gs 를 고친 뒤에는 꼭 다시 실행한다:   node backend/make-app-copy.js   (c004 폴더에서) */
'use strict';
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, 'Code.gs'), 'utf8');
const out = '/* backend/Code.gs 를 그대로 옮긴 것이다. 손으로 고치지 말고 node backend/make-app-copy.js 로 다시 만든다. */\n' +
  'window.BACKEND_CODE = ' + JSON.stringify(src).replace(/<\/script/gi, '<\\/script') + ';\n';
fs.writeFileSync(path.join(__dirname, '..', 'app', 'js', 'backend-code.js'), out);
console.log('app/js/backend-code.js 를 만들었습니다 (' + src.length + '자)');
