/* window.Store 를 고른다. apiUrl 이 있고 RemoteStore 가 실려 있으면 그것을, 아니면 LocalStore 를 쓴다. */
(function () {
  'use strict';
  var cfg = window.APP_CONFIG || {};
  var remote = !!(cfg.apiUrl && window.RemoteStore);
  window.Store = remote ? window.RemoteStore : window.LocalStore;
  window.STORE_KIND = remote ? 'remote' : 'local';
})();
