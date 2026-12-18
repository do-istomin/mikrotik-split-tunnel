'use strict';
const byId = id => document.getElementById(id);
const summary = byId('count');
const select = byId('stage');
const descriptions = {
  '01-prepare.rsc': 'Подготовка таблицы, маршрутов и правил. Переходы к новой политике пока выключены.',
  '02-destinations.rsc': 'Добавляет недостающие записи. Не удаляет адреса, уже внесённые в список.',
  '03-enable.rsc': 'Проверяет условия и включает выбор маршрута. Импортируйте после проверки предыдущих шагов.',
  '04-status.rsc': 'Показывает маршруты и счётчики. Только чтение.',
  '05-disable.rsc': 'Откат. Отключает переходы и связанные правила NAT и MSS. Новые соединения вернутся к обычной маршрутизации.'
};
let generated, config;
const lines = id => byId(id).value.split('\n').map(s => s.trim()).filter(Boolean);
const notice = text => { byId('notice').textContent = text; };

function preview() {
  byId('description').textContent = descriptions[select.value] || 'Проверьте параметры формы.';
  byId('preview').textContent = generated?.files[select.value] || '';
  notice('');
}

function update() {
  const existing = byId('existing').checked;
  const fixed = byId('nat').value === 'static';
  byId('snatLabel').hidden = !fixed;
  byId('listFields').hidden = existing;
  const stage = select.value;
  select.replaceChildren();
  generated = undefined;
  summary.className = '';
  byId('path').textContent = '—';
  try {
    config = {
      name: byId('name').value.trim(), tunnel: byId('tunnel').value.trim(),
      inputs: lines('inputs').map(line => {
        const pair = line.split(/\s+/);
        if (pair.length !== 2) throw new Error('В каждой строке нужны интерфейс и сеть.');
        return { interface: pair[0], source: pair[1] };
      }),
      nat: fixed ? byId('snat').value.trim() : byId('nat').value,
      mss: byId('mss').valueAsNumber, exclude: lines('exclude'),
      allowDefault: byId('default').checked, fastTrackChecked: byId('fast').checked,
      existingList: existing
    };
    generated = SplitTunnel.build(config, existing ? '' : byId('dest').value);
    const files = Object.keys(generated.files);
    for (const filename of files) select.add(new Option(filename, filename));
    if (files.includes(stage)) select.value = stage;
    byId('path').textContent = config.tunnel;
    const dest = existing ? 'Готовый список' : 'Назначения · ' + generated.destinations.length;
    summary.textContent = 'Источники · ' + config.inputs.length + '     /     ' + dest +
      '     /     Файлы · ' + files.length;
  } catch (e) {
    summary.textContent = 'Проверьте настройки. ' + e.message;
    summary.className = 'error';
  }
  for (const id of ['stage','save','copy','config','archive']) byId(id).disabled = !generated;
  preview();
}

function download(filename, text) {
  const url = URL.createObjectURL(text instanceof Blob ? text : new Blob([text], {type:'text/plain;charset=utf-8'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
byId('archive').onclick = () => download(config.name + '.local.zip', zipScripts(generated.files));
byId('save').onclick = () => download(select.value, generated.files[select.value]);
byId('config').onclick = () => download(config.name + '.local.json', JSON.stringify(config, null, 2) + '\n');
byId('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(generated.files[select.value]);
    notice('Скопировано.');
  } catch {
    notice('Буфер обмена недоступен. Скачайте файл или выделите текст вручную.');
  }
};
byId('open').onclick = () => byId('files').click();
byId('files').onchange = async event => {
  const files = [...event.target.files];
  event.target.value = '';
  try {
    if (files.reduce((n, file) => n + file.size, 0) > 1024 * 1024)
      throw new Error('Выберите файлы суммарно до 1 МБ.');
    const contents = await Promise.all(files.map(file => file.text()));
    const field = byId('dest');
    const entries = SplitTunnel.readList([field.value, ...contents].join('\n'), byId('default').checked);
    field.value = entries.join('\n');
    update();
  } catch (e) {
    window.alert('Список не загружен. ' + e.message);
  }
};
byId('clear').onclick = () => { byId('dest').value = ''; update(); byId('dest').focus(); };
byId('multi').onclick = () => {
  byId('inputs').value = '@LAN 192.168.88.0/24\n@LAN 192.168.50.0/24\nwg-users 192.168.77.0/24\nbridge 192.168.78.0/24';
  update();
};
select.onchange = preview;
byId('form').oninput = update;
byId('form').onsubmit = e => e.preventDefault();
byId('form').onreset = () => setTimeout(update, 0);
update();
