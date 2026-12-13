const get = (id) => document.getElementById(id);
const canvas = get('canvas');
const context = canvas.getContext('2d');
const tabs = [];
let active;
let nextId = 1;
let mode = 'outline';
let drag;

function makeTab() {
  const tab = { id: nextId++, image: null, name: '', marks: [], redo: [], load: 0 };
  tabs.push(tab);
  select(tab);
}

function select(tab) {
  active = tab;
  drag = null;
  get('status').textContent = tab.message || (tab.image ? '編集できます' : '画像を貼り付けて開始');
  renderTabs();
  refresh();
}

function renderTabs() {
  const tabList = get('tabs');
  tabList.replaceChildren();
  for (const tab of tabs) {
    const row = document.createElement('div');
    row.className = tab === active ? 'tab active' : 'tab';
    const button = document.createElement('button');
    button.id = 'image-tab-' + tab.id;
    button.textContent = tab.name || '画像 ' + tab.id;
    button.title = button.textContent;
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-selected', String(tab === active));
    button.setAttribute('aria-controls', 'editor');
    button.tabIndex = tab === active ? 0 : -1;
    button.onclick = () => { select(tab); get(button.id).focus(); };
    button.onkeydown = (event) => {
      const index = tabs.indexOf(tab);
      const destinations = {
        ArrowLeft: (index + tabs.length - 1) % tabs.length,
        ArrowRight: (index + 1) % tabs.length,
        Home: 0,
        End: tabs.length - 1,
      };
      if (!Object.hasOwn(destinations, event.key)) return;
      event.preventDefault();
      select(tabs[destinations[event.key]]);
      get('image-tab-' + active.id).focus();
    };
    const close = document.createElement('button');
    close.textContent = '×';
    close.setAttribute('aria-label', button.textContent + 'を閉じる');
    close.onclick = () => {
      const index = tabs.indexOf(tab);
      tabs.splice(index, 1);
      tab.image?.close();
      if (!tabs.length) makeTab();
      else if (active === tab) select(tabs[Math.min(index, tabs.length - 1)]);
      else renderTabs();
      get('image-tab-' + active.id).focus();
    };
    row.append(button, close);
    tabList.append(row);
  }
  get('editor').setAttribute('aria-labelledby', 'image-tab-' + active.id);
}

function refresh() {
  const image = active.image;
  canvas.hidden = !image;
  get('empty').hidden = Boolean(image);
  get('download').disabled = !image;
  get('undo').disabled = !active.marks.length;
  get('redo').disabled = !active.redo.length;
  get('size').textContent = image ? image.width + ' × ' + image.height + ' px' : '';
  if (!image) return;
  if (canvas.width !== image.width || canvas.height !== image.height) {
    canvas.width = image.width;
    canvas.height = image.height;
  }
  draw();
}

function drawMark(mark) {
  const { x, y, width, height } = mark;
  if (mark.mode === 'fill') {
    context.fillStyle = '#808080';
    context.fillRect(x, y, width, height);
    return;
  }
  const line = Math.min(mark.line, width / 2, height / 2);
  context.strokeStyle = '#ff2938';
  context.lineWidth = line;
  context.strokeRect(x + line / 2, y + line / 2, width - line, height - line);
}

function draw() {
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.drawImage(active.image, 0, 0);
  active.marks.forEach(drawMark);
  if (drag) drawMark(drag.mark);
}

function message(tab, value) {
  tab.message = value;
  if (active === tab) get('status').textContent = value;
}

async function loadImage(file, tab = active) {
  const request = ++tab.load;
  message(tab, '画像を読み込み中…');
  try {
    const image = await createImageBitmap(file);
    if (!tabs.includes(tab) || request !== tab.load) {
      image.close();
      return;
    }
    tab.image?.close();
    tab.image = image;
    tab.name = file.name || '画像 ' + tab.id;
    tab.marks = [];
    tab.redo = [];
    message(tab, '画像を読み込みました');
    renderTabs();
    if (tab === active) {
      drag = null;
      refresh();
    }
  } catch {
    if (request === tab.load) message(tab, '画像を開けませんでした。PNGやJPEGをお試しください。');
  }
}

function importImage(file) {
  if (!file) return;
  if (active.image || active.message === '画像を読み込み中…') makeTab();
  void loadImage(file);
}

function position(event) {
  const box = canvas.getBoundingClientRect();
  const scale = Math.min(box.width / canvas.width, box.height / canvas.height);
  return {
    x: Math.max(0, Math.min(canvas.width, Math.round((event.clientX - box.left - (box.width - canvas.width * scale) / 2) / scale))),
    y: Math.max(0, Math.min(canvas.height, Math.round((event.clientY - box.top - (box.height - canvas.height * scale) / 2) / scale))),
    scale,
  };
}

function updateDrag(event) {
  const end = position(event);
  drag.mark.x = Math.min(drag.start.x, end.x);
  drag.mark.y = Math.min(drag.start.y, end.y);
  drag.mark.width = Math.abs(drag.start.x - end.x);
  drag.mark.height = Math.abs(drag.start.y - end.y);
}

canvas.onpointerdown = (event) => {
  if (event.button !== 0 || drag) return;
  const start = position(event);
  drag = { id: event.pointerId, start, mark: { mode, x: start.x, y: start.y, width: 0, height: 0, line: Math.max(2, Math.round(3 / start.scale)) } };
  canvas.setPointerCapture(event.pointerId);
};
canvas.onpointermove = (event) => {
  if (drag?.id !== event.pointerId) return;
  updateDrag(event);
  draw();
};
canvas.onpointerup = (event) => {
  if (drag?.id !== event.pointerId) return;
  updateDrag(event);
  const mark = drag.mark;
  drag = null;
  if (mark.width && mark.height) {
    active.marks.push(mark);
    active.redo = [];
    message(active, mark.mode === 'fill' ? 'グレー塗りを追加しました' : '赤枠を追加しました');
  }
  refresh();
};
canvas.onlostpointercapture = (event) => {
  if (drag?.id !== event.pointerId) return;
  drag = null;
  refresh();
};

function history(from, to, label) {
  if (!active[from].length) return;
  active[to].push(active[from].pop());
  message(active, label);
  refresh();
}

get('undo').onclick = () => history('marks', 'redo', '元に戻しました');
get('redo').onclick = () => history('redo', 'marks', 'やり直しました');
for (const tool of ['outline', 'fill']) {
  get(tool).onclick = () => {
    mode = tool;
    get('outline').setAttribute('aria-pressed', String(mode === 'outline'));
    get('fill').setAttribute('aria-pressed', String(mode === 'fill'));
  };
}
get('add').onclick = () => { makeTab(); get('image-tab-' + active.id).focus(); };
get('browse').onclick = () => get('file').click();
get('file').onchange = (event) => {
  importImage(event.target.files[0]);
  event.target.value = '';
};
document.addEventListener('paste', (event) => {
  const file = Array.from(event.clipboardData?.files || []).find((item) => item.type.startsWith('image/'));
  if (!file) return;
  event.preventDefault();
  importImage(file);
});
const work = get('work');
document.addEventListener('dragover', (event) => {
  if (Array.from(event.dataTransfer.types).includes('Files')) event.preventDefault();
});
document.addEventListener('drop', (event) => {
  if (event.dataTransfer.files.length) event.preventDefault();
});
work.ondragover = (event) => {
  if (Array.from(event.dataTransfer.types).includes('Files')) work.classList.add('dragover');
};
work.ondragleave = (event) => {
  if (!work.contains(event.relatedTarget)) work.classList.remove('dragover');
};
work.ondrop = (event) => {
  work.classList.remove('dragover');
  const file = event.dataTransfer.files[0];
  if (file) importImage(file);
};

get('download').onclick = () => {
  const tab = active;
  const filename = (tab.name.replace(/\.[^.]+$/, '') || '画像') + '-編集済み.png';
  const pending = drag;
  drag = null;
  draw();
  canvas.toBlob((blob) => {
    if (!blob) {
      message(tab, 'PNGを作成できませんでした');
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    message(tab, 'PNGを作成しました');
  }, 'image/png');
  drag = pending;
  if (drag) draw();
};

makeTab();
