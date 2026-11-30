/* 앱 설정.
   apiUrl     : 구글 앱스 스크립트 웹앱 주소. 비어 있으면 이 기기 안에만 저장한다(LocalStore).
   churchName : 화면 왼쪽 위에 보이는 교회 이름.
   pastorCode : 목사님 기능을 켜는 교회 코드. LocalStore 에서만 쓴다.
   iceServers : (없어도 됨) 방장 음성(WebRTC)이 쓰는 연결 도우미 목록. 넣지 않으면 공개 STUN 만 쓴다.
                직접 연결이 막히는 통신망이 있으면 중계 서버(TURN)를 여기에 더한다. 이 파일은 누구나 볼 수 있으니
                오래 쓰는 비밀번호를 넣지 않는다.
                예: iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'turn:주소:3478', username: '…', credential: '…' }] */
window.APP_CONFIG = { apiUrl: 'https://script.google.com/macros/s/AKfycbzmsvoNVf2P9LHk1hLEZUVzEfRnG2L2bSJTEpkQFas39f27MH9ooGYxii7QuU60xkIGsw/exec', churchName: '새벽교회', pastorCode: '0000' };
