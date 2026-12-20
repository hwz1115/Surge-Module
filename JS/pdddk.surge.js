// 拼多多打卡（自动获取 CK）— Surge 适配层
// 原 QX 脚本：TG@ZenMoFiShi
// https://raw.githubusercontent.com/ZenmoFeiShi/Qx/refs/heads/main/pdddk.js
//
// 原脚本用了 Quantumult X 专属 API（$prefs / $notify / $task.fetch），
// 直接把 script-path 指向原 JS 在 Surge 里会报错。本文件提供等价的
// Surge API（$persistentStore / $notification.post / $httpClient），
// 再加载原脚本执行，因此打卡逻辑与原版完全一致，并能跟随原作者更新。
// 原脚本代码缓存在本地 24 小时：获取 CK 时优先用缓存，不阻塞拼多多请求；
// 每日定时打卡时检查并刷新缓存。CK 只保存在 Surge 本地存储中。

var PDD_UPSTREAM_URL =
  "https://raw.githubusercontent.com/ZenmoFeiShi/Qx/refs/heads/main/pdddk.js?v=1.0.0";
var PDD_CACHE_KEY = "pdddk_upstream_code_v1";
var PDD_CACHE_TIME_KEY = "pdddk_upstream_time_v1";
var PDD_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

// ---- QX API 兼容层（供原脚本使用）----

// $prefs.valueForKey(key) / setValueForKey(value, key)
// 注意 Surge 的 $persistentStore.write(data, key) 参数顺序与 QX 相反。
var $prefs = {
  valueForKey: function (key) {
    return $persistentStore.read(key);
  },
  setValueForKey: function (value, key) {
    return $persistentStore.write(String(value), key);
  },
  removeValueForKey: function (key) {
    return $persistentStore.write(null, key);
  }
};

// $notify(title, subtitle, body)
var $notify = function (title, subtitle, body) {
  $notification.post(title || "", subtitle || "", body || "");
};

// $task.fetch({url, method, headers, body}) -> Promise<{statusCode, headers, body}>
var $task = {
  fetch: function (opts) {
    return new Promise(function (resolve, reject) {
      var method = String((opts && opts.method) || "GET").toLowerCase();
      var fn = $httpClient[method] || $httpClient.get;
      fn.call(
        $httpClient,
        {
          url: opts.url,
          headers: opts.headers || {},
          body: opts.body,
          // 原脚本自带 20 秒超时；Surge $httpClient 默认只有 5 秒，必须放宽。
          timeout: 20,
          // 关闭自动 Cookie 处理，否则手动设置的 Cookie 头会被 Surge 接管。
          "auto-cookie": false
        },
        function (error, response, data) {
          if (error) {
            reject(new Error(String(error)));
          } else {
            resolve({
              statusCode: response ? response.status : 0,
              headers: response ? response.headers : {},
              body: data || ""
            });
          }
        }
      );
    });
  }
};

// Surge 的 JSC 引擎没有 clearTimeout（仅 WebView 引擎有），原脚本会调用它。
if (typeof clearTimeout === "undefined") {
  var clearTimeout = function () {};
}

// ---- 加载并执行原脚本 ----

function pddRunUpstream(code) {
  try {
    // 直接 eval：原脚本能看到上面的 $prefs / $notify / $task 兼容层，
    // 以及 Surge 注入的 $request / $done。原脚本自己负责调用 $done()。
    eval(code);
  } catch (e) {
    console.log(
      "[拼多多打卡][Surge] 原脚本执行异常：" +
        ((e && (e.message || e.error)) || String(e))
    );
    $done({});
  }
}

function pddFetchUpstream(callback) {
  $httpClient.get(
    {
      url: PDD_UPSTREAM_URL,
      headers: { "User-Agent": "Surge" },
      timeout: 15,
      "auto-cookie": false
    },
    function (error, response, data) {
      var ok =
        !error &&
        response &&
        response.status === 200 &&
        data &&
        data.length > 500;
      if (ok) {
        try {
          $persistentStore.write(data, PDD_CACHE_KEY);
          $persistentStore.write(String(Date.now()), PDD_CACHE_TIME_KEY);
        } catch (e) {
          console.log("[拼多多打卡][Surge] 缓存原脚本失败：" + e);
        }
        callback(data);
      } else {
        console.log(
          "[拼多多打卡][Surge] 拉取原脚本失败：" +
            (error || ("HTTP " + (response ? response.status : "?")))
        );
        callback(null);
      }
    }
  );
}

var pddIsRequest =
  typeof $request !== "undefined" && $request !== null;

var pddCachedCode = null;
var pddCachedAt = 0;
try {
  pddCachedCode = $persistentStore.read(PDD_CACHE_KEY);
  pddCachedAt = Number($persistentStore.read(PDD_CACHE_TIME_KEY) || 0);
} catch (e) {
  pddCachedCode = null;
}

if (pddIsRequest) {
  // 获取 CK：有缓存就直接跑，绝不让拼多多的请求等 GitHub。
  // 只有第一次（无缓存）才拉取原脚本。
  if (pddCachedCode) {
    pddRunUpstream(pddCachedCode);
  } else {
    pddFetchUpstream(function (code) {
      if (code) {
        pddRunUpstream(code);
      } else {
        $done({});
      }
    });
  }
} else {
  // 定时打卡（或手动运行）：缓存超过 24 小时先刷新，刷新失败用旧缓存兜底。
  var pddCacheFresh =
    pddCachedCode && Date.now() - pddCachedAt < PDD_CACHE_TTL_MS;
  if (pddCacheFresh) {
    pddRunUpstream(pddCachedCode);
  } else {
    pddFetchUpstream(function (code) {
      if (code || pddCachedCode) {
        pddRunUpstream(code || pddCachedCode);
      } else {
        $notification.post(
          "拼多多打卡",
          "脚本加载失败",
          "无法从 GitHub 拉取原脚本且无本地缓存，请检查网络后手动运行一次定时脚本"
        );
        $done({});
      }
    });
  }
}
