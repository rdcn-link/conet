'use strict';

const element = id => document.getElementById(id);
const requested = new URLSearchParams(location.search).get('next') || '';
const returnPath = /^\/(?:app-robot\/?|product-robot\/?|analyses\/robot-[a-f0-9]{32}\/[A-Za-z0-9-]{1,100}\/?|apps\/robot-[a-f0-9]{32}\/?)$/.test(requested)
  ? requested : '';

async function request(path, body) {
  const response = await fetch('/api/admin/' + path, body === undefined ? undefined : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || '管理员服务暂不可用');
  return data;
}

function message(text, error = false) {
  element('message').textContent = text;
  element('message').toggleAttribute('data-error', error);
}

function render(authenticated) {
  element('title').textContent = authenticated ? 'CoNet 管理' : '管理员登录';
  element('login').hidden = authenticated;
  element('management').hidden = !authenticated;
  element('logout').hidden = !authenticated;
}

element('login').addEventListener('submit', async event => {
  event.preventDefault();
  const button = element('login').querySelector('button');
  const token = element('token');
  button.disabled = true;
  message('');
  try {
    await request('session', { token: token.value.trim() });
    token.value = '';
    if (returnPath) location.replace(returnPath);
    else render(true);
  } catch (error) {
    message(error.message, true);
    token.select();
  } finally {
    button.disabled = false;
  }
});

element('logout').addEventListener('click', async () => {
  const button = element('logout');
  button.disabled = true;
  try {
    await request('logout', {});
    message('已退出登录');
    render(false);
  } catch (error) {
    message(error.message, true);
  } finally {
    button.disabled = false;
  }
});

request('session').then(({ authenticated }) => {
  if (authenticated && returnPath) location.replace(returnPath);
  else render(authenticated);
}).catch(error => message(error.message, true));
