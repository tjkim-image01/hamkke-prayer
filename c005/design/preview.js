const readings = [
  { intention: '교회를 위한 기도', title: '말씀으로 새로워지는 교회', text: '올 한 해 우리 교회가 말씀 앞에 다시 서게 하시고, 듣는 데서 그치지 않고 살아 내는 교회가 되게 하시기를 기도합니다.' },
  { intention: '새 달을 위한 기도', title: '기다림과 감사의 달', text: '한 해를 돌아보며 받은 은혜를 세어 보게 하시고, 오실 주님을 기다리는 마음을 주시기를 기도합니다.' },
  { intention: '성도를 위한 기도', title: '치료 중인 성도들의 회복', text: '병상에 있는 성도들과 곁을 지키는 가족들을 위해 기도합니다. 아픈 몸을 고치시고 지친 마음을 붙들어 주시기를 구합니다.' },
  { intention: '이웃을 위한 기도', title: '성탄을 기다리는 이웃들', text: '교회 둘레의 이웃들이 성탄의 기쁨을 함께 누리게 하시고, 우리가 먼저 찾아가게 하시기를 기도합니다.' },
  { intention: '가정을 위한 기도', title: '서로의 마음을 살피는 가정', text: '가까운 사람의 기쁨과 걱정에 귀를 기울이고, 먼저 고마움을 말하는 하루를 보내게 해 주세요.' },
  { intention: '오늘을 위한 기도', title: '기도한 마음으로 사는 하루', text: '이 아침에 드린 기도를 잊지 않고, 오늘 만나는 사람들에게 작은 친절을 건네게 해 주세요.' },
];

const home = document.querySelector('#home');
const prayer = document.querySelector('#prayer');
const heading = document.querySelector('#prayer-title');
const copy = document.querySelector('.prayer-copy');
const roomControls = document.querySelector('.prayer-controls');
const previous = document.querySelector('#previous');
const next = document.querySelector('#next');
const toggle = document.querySelector('#toggle-play');
const track = document.querySelector('.progress');
const dialog = document.querySelector('dialog');
const panelTitle = document.querySelector('#panel-title');
const panelCopy = document.querySelector('#panel-copy');
const sceneTime = 18_000;

let activeStep = 0;
let elapsed = 0;
let lastFrame = 0;
let frame = 0;
let playing = false;

const segments = readings.map((reading, index) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.setAttribute('aria-label', `${index + 1}번째 기도, ${reading.title}`);
  button.innerHTML = '<span class="track" aria-hidden="true"><i></i></span>';
  button.addEventListener('click', () => showStep(index));
  track.append(button);
  return button;
});

function paintProgress() {
  segments[activeStep].style.setProperty('--fill', String(elapsed / sceneTime));
}

function showStep(index, animate = true) {
  activeStep = index;
  elapsed = 0;
  const reading = readings[index];
  document.querySelector('#step-count').textContent = `${index + 1} / ${readings.length}`;
  document.querySelector('#prayer-intention').textContent = reading.intention;
  heading.textContent = reading.title;
  document.querySelector('#prayer-text').textContent = reading.text;
  previous.disabled = index === 0;
  next.disabled = index === readings.length - 1;
  for (const [position, button] of segments.entries()) {
    button.classList.toggle('done', position < index);
    button.style.setProperty('--fill', position < index ? '1' : '0');
    if (position === index) button.setAttribute('aria-current', 'step');
    else button.removeAttribute('aria-current');
  }
  copy.classList.remove('turn');
  if (animate) requestAnimationFrame(() => copy.classList.add('turn'));
}

function runFrame(time) {
  if (!playing) return;
  if (lastFrame) elapsed = Math.min(sceneTime, elapsed + Math.min(100, time - lastFrame));
  lastFrame = time;
  paintProgress();
  if (elapsed === sceneTime) {
    if (activeStep + 1 >= readings.length) {
      setPlaying(false);
      return;
    }
    showStep(activeStep + 1);
  }
  frame = requestAnimationFrame(runFrame);
}

function setPlaying(value) {
  cancelAnimationFrame(frame);
  playing = value;
  prayer.dataset.playing = String(playing);
  toggle.querySelector('use').setAttribute('href', playing ? '#i-pause' : '#i-play');
  toggle.querySelector('span').textContent = playing ? '멈춤' : elapsed > 0 && elapsed < sceneTime ? '계속' : '시작';
  if (playing) {
    if (elapsed === sceneTime) showStep(0);
    lastFrame = 0;
    frame = requestAnimationFrame(runFrame);
  }
}

function showScreen() {
  const inRoom = location.hash === '#prayer';
  home.hidden = inRoom;
  prayer.hidden = !inRoom;
  if (inRoom) showStep(0, false);
  setPlaying(false);
  const screen = inRoom ? prayer : home;
  screen.classList.remove('enter');
  requestAnimationFrame(() => screen.classList.add('enter'));
  document.title = inRoom ? '새벽기도방 · 오늘 기도' : '오늘 기도';
  window.scrollTo(0, 0);
  if (inRoom) heading.focus({ preventScroll: true });
}

window.addEventListener('hashchange', showScreen);
showScreen();
roomControls.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (button === previous && activeStep > 0) showStep(activeStep - 1);
  if (button === next && activeStep < readings.length - 1) showStep(activeStep + 1);
  if (button === toggle) setPlaying(!playing);
});

const panels = {
  ask: ['기도 부탁하기', '함께 기도하고 싶은 내용을 적어 보세요.'],
  word: ['오늘 말씀', '두려워하지 말라. 내가 너와 함께 함이라. · 이사야 41:10'],
  mine: ['내 기도', '부탁한 기도와 함께 기도한 내용을 모아 볼 수 있어요.'],
  settings: ['설정', '기기에서 화면 움직임 줄이기를 켜면 배경 움직임이 멈춥니다.'],
  chat: ['채팅하기', '오늘도 함께 기도합니다. 아멘.'],
  voice: ['음성 보내기', '실제 기도방에서는 방장이 음성을 보낼 수 있어요.'],
  end: ['기도를 마칠까요?', '함께한 기도를 마치고 홈으로 돌아갑니다.'],
  guideHome: ['안내 듣기', '기도하러 들어가기를 누르면 새벽기도방이 열립니다. 기도를 부탁하려면 아래의 기도 부탁하기 버튼을 누르세요.'],
  guideRoom: ['안내 듣기', '시작을 누르면 여섯 가지 기도 제목이 차례로 나옵니다. 이전과 다음 버튼으로 기도 제목을 선택할 수 있어요.'],
};

function panel(name) {
  const [title, text] = panels[name];
  panelTitle.textContent = title;
  const paragraph = document.createElement('p');
  paragraph.textContent = text;
  panelCopy.replaceChildren(paragraph);
  if (name === 'ask') {
    const field = document.createElement('textarea');
    field.placeholder = '기도 부탁을 적는 자리';
    field.setAttribute('aria-label', '기도 부탁 내용');
    panelCopy.append(field);
  }
  if (name === 'end') {
    const back = document.createElement('a');
    back.className = 'solid-button';
    back.href = '#home';
    back.textContent = '홈으로 돌아가기';
    back.addEventListener('click', () => dialog.close(), { once: true });
    panelCopy.append(back);
  }
  dialog.showModal();
  if (name === 'guideHome' || name === 'guideRoom') {
    if (!window.speechSynthesis) return;
    const narration = new SpeechSynthesisUtterance(text);
    narration.lang = 'ko-KR';
    window.speechSynthesis.speak(narration);
  }
}

document.addEventListener('click', (event) => {
  const item = event.target.closest('[data-panel], [data-guide]');
  if (!item) return;
  panel(item.dataset.panel || (item.dataset.guide === 'home' ? 'guideHome' : 'guideRoom'));
});
dialog.addEventListener('close', () => window.speechSynthesis?.cancel());
