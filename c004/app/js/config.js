/* 앱 설정.
   firebase   : (없어도 됨) 파이어베이스 설정. 넣으면 모든 사람이 파이어베이스에 저장한다(FirebaseStore). apiUrl 보다 먼저 쓴다.
                파이어베이스 콘솔의 firebaseConfig 값 여섯 가지를 그대로 넣는다. 이 값들은 비밀이 아니다(누가 무엇을 할 수 있는지는 규칙이 정한다).
                예: firebase: { apiKey: '…', authDomain: '…', projectId: '…', storageBucket: '…', messagingSenderId: '…', appId: '…' }
                설치 순서는 backend-firebase/설치안내.md 와 앱의 설정 > 파이어베이스 설치 안내에 있다.
   apiUrl     : 구글 앱스 스크립트 웹앱 주소(예전 방식). firebase 가 없을 때 쓴다. 둘 다 없으면 이 기기 안에만 저장한다(LocalStore).
   churchName : 화면 왼쪽 위에 보이는 교회 이름.
   pastorCode : 목사님 기능을 켜는 교회 코드. LocalStore 에서만 쓴다.
   iceServers : (없어도 됨) 방장 음성(WebRTC)이 쓰는 연결 도우미 목록. 넣지 않으면 공개 STUN 만 쓴다.
                직접 연결이 막히는 통신망이 있으면 중계 서버(TURN)를 여기에 더한다. 이 파일은 누구나 볼 수 있으니
                오래 쓰는 비밀번호를 넣지 않는다.
                예: iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'turn:주소:3478', username: '…', credential: '…' }] */
window.APP_CONFIG = {
  firebase: {
    apiKey: 'AIzaSyDIBzJygE3_02Ju7LO8vjABm-MmVQ22OWM',
    authDomain: 'hamkke-prayer.firebaseapp.com',
    projectId: 'hamkke-prayer',
    storageBucket: 'hamkke-prayer.firebasestorage.app',
    messagingSenderId: '421427345333',
    appId: '1:421427345333:web:79d9c882954e7eb5028bfc'
  },
  apiUrl: 'https://script.google.com/macros/s/AKfycbzmsvoNVf2P9LHk1hLEZUVzEfRnG2L2bSJTEpkQFas39f27MH9ooGYxii7QuU60xkIGsw/exec', churchName: '새벽교회', pastorCode: '0000' };
