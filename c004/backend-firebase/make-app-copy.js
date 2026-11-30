/* firestore.rules 를 앱 안에서 복사할 수 있게 app/js/firebase-rules.js 로 옮겨 적는다.
   앱의 "파이어베이스 설치 안내" 화면(#/setup)이 이 파일을 불러 "규칙 복사하기"에 쓴다.
   firestore.rules 를 고친 뒤에는 꼭 다시 실행한다:   node backend-firebase/make-app-copy.js   (c004 폴더에서)
   그리고 파이어베이스 콘솔의 규칙 탭에도 새 규칙을 다시 붙여 넣고 게시해야 한다. */
'use strict';
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, 'firestore.rules'), 'utf8');
const out = '/* backend-firebase/firestore.rules 를 그대로 옮긴 것이다. 손으로 고치지 말고 node backend-firebase/make-app-copy.js 로 다시 만든다. */\n' +
  'window.FIREBASE_RULES = ' + JSON.stringify(src).replace(/<\/script/gi, '<\\/script') + ';\n';
fs.writeFileSync(path.join(__dirname, '..', 'app', 'js', 'firebase-rules.js'), out);
console.log('app/js/firebase-rules.js 를 만들었습니다 (' + src.length + '자, ' + src.split('\n').length + '줄)');
