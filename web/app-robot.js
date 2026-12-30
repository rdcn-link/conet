'use strict';

const element = id => document.getElementById(id);
const states = {
  designing: '设计中', testing: '试跑中', pending_review: '待审批',
  publishing: '发布中', approved: '已上线', rejected: '已退回',
  interrupted: '已中断', skipped: '已跳过', failed: '失败'
};
let dashboard;
let selected = '';
let detailRequest = 0;
let loading = false;

function message(text, error = false) {
  element('message').textContent = text;
  element('message').toggleAttribute('data-error', error);
}

const request = (path = '', body) => ConetAdmin.request('/api/app-robot' + path, body);

function time(value) {
  return value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '—';
}

function interval(seconds) {
  if (seconds % 3600 === 0) return '每 ' + seconds / 3600 + ' 小时';
  if (seconds % 60 === 0) return '每 ' + seconds / 60 + ' 分钟';
  return '每 ' + seconds + ' 秒';
}

function renderList() {
  const filter = element('filter').value;
  const list = element('records');
  list.replaceChildren();
  const records = dashboard.records.filter(row => filter === 'all' || row.state === filter);
  if (!records.length) {
    const item = document.createElement('li');
    item.textContent = '暂无符合条件的记录';
    list.append(item);
  }
  for (const record of records) {
    const item = document.createElement('li');
    const button = document.createElement('button');
    const name = document.createElement('strong');
    const meta = document.createElement('small');
    button.type = 'button';
    button.className = 'candidate-item';
    button.setAttribute('aria-current', String(record.id === selected));
    name.textContent = record.title || '应用开发任务';
    meta.textContent = states[record.state] + ' · ' + time(record.created_at);
    button.append(name, meta);
    button.addEventListener('click', () => openDraft(record.id).catch(e => message(e.message, true)));
    item.append(button);
    list.append(item);
  }
}

function renderDashboard(data) {
  dashboard = data;
  element('interval').textContent = data.enabled ? interval(data.interval_seconds) : '已暂停';
  element('next').textContent = data.enabled ? time(data.next_run_at) : '—';
  element('pending').textContent = data.pending;
  element('toggle').textContent = data.enabled ? '暂停定时开发' : '启用定时开发';
  element('run').disabled = data.busy || data.pending >= 10;
  renderList();
}

async function openDraft(id) {
  const requestId = ++detailRequest;
  const record = await request('/' + id);
  if (requestId !== detailRequest) return;
  if (selected !== id) element('note').value = '';
  selected = id;
  renderList();
  element('detail-title').textContent = record.title || '应用开发任务';
  element('detail-state').textContent = states[record.state];
  element('detail-empty').hidden = true;
  element('details').hidden = false;
  element('description').textContent = record.description || '';
  element('error').hidden = !record.error;
  element('error').textContent = record.error || '';
  element('proposal').hidden = !record.application_yaml;
  element('rationale').textContent = record.rationale || '';
  element('test').textContent = record.smoke_test?.state === 'succeeded'
    ? '通过 · ' + time(record.smoke_test.finished_at)
    : '尚无成功的试跑记录';
  element('app-yaml').textContent = record.application_yaml || '';
  element('job-yaml').textContent = record.job_yaml || '';
  element('review-summary').hidden = !record.review_note;
  element('review-summary').textContent = record.review_note
    ? '审批意见 · ' + time(record.reviewed_at) + ' · ' + record.review_note : '';
  const url = record.publication?.url;
  const publicLink = element('publication');
  publicLink.hidden = !/^\/apps\/robot-app-[a-f0-9]{32}\/$/.test(url || '');
  if (!publicLink.hidden) publicLink.href = url;
  element('review').hidden = record.state !== 'pending_review' && record.state !== 'publishing';
  element('review').querySelector('[value="reject"]').disabled = record.state === 'publishing';
}

async function refresh() {
  renderDashboard(await request());
  if (selected) await openDraft(selected);
}

async function action(run) {
  if (loading) return;
  loading = true;
  try {
    await run();
  } catch (error) {
    message(error.message, true);
  } finally {
    loading = false;
  }
}

element('filter').addEventListener('change', renderList);
element('refresh').addEventListener('click', () => action(refresh));
element('toggle').addEventListener('click', () => action(async () => {
  renderDashboard(await request('/settings', { enabled: !dashboard.enabled }));
  message('');
}));
element('run').addEventListener('click', () => action(async () => {
  const record = await request('/run', {});
  element('filter').value = 'all';
  await refresh();
  await openDraft(record.id);
  message('已开始开发应用');
}));
element('review').addEventListener('submit', event => {
  event.preventDefault();
  const decision = event.submitter.value;
  const reviewNote = element('note').value.trim();
  if (!reviewNote) { message('请填写审批意见', true); return; }
  action(async () => {
    await request('/' + selected + '/' + decision, { review_note: reviewNote });
    element('note').value = '';
    await refresh();
    message(decision === 'approve' ? '应用已上线' : '应用已退回');
  });
});
setInterval(() => {
  if (dashboard?.busy && !loading) action(refresh);
}, 5000);

action(refresh);
