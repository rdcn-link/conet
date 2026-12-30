'use strict';

window.ConetAdmin = {
  async request(path, body) {
    const response = await fetch(path, body === undefined ? undefined : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    if (response.status === 401) {
      location.replace('/admin/?next=' + encodeURIComponent(location.pathname));
      throw new Error('请重新登录 CoNet 管理员');
    }
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || '请求失败');
    return data;
  }
};
