// Cloudflare Turnstile: checks quietly that a real person is using the contact form.
// Most people never see it. If Cloudflare is unsure, a tick box appears above Send.
//
// Nothing loads from Cloudflare until someone starts using the form.

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const TIMEOUT = 15000;

let loading;
function loadTurnstile() {
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT;
    script.async = true;
    script.onload = () => resolve(window.turnstile);
    script.onerror = () => {
      loading = undefined; // let the next try load it again
      script.remove();
      reject(new Error('unavailable'));
    };
    document.head.append(script);
  });
  return loading;
}

export function createSpamCheck(container, sitekey) {
  let widget;
  let used = false;
  let needsTick = false;
  let waiting; // the Send that's waiting for a token

  function settle(how, value) {
    waiting?.[how](value);
    waiting = undefined;
  }

  function setNeedsTick(value) {
    needsTick = value;
    container.classList.toggle('is-visible', value);
    if (value) settle('reject', new Error('tick'));
  }

  async function start() {
    const turnstile = await loadTurnstile();
    if (widget === undefined) {
      widget = turnstile.render(container, {
        sitekey,
        appearance: 'interaction-only',
        theme: 'light',
        // The normal box is 300px wide, too wide for the smallest phones
        size: container.parentElement.clientWidth < 280 ? 'compact' : 'normal',
        'response-field': false,
        callback: (token) => settle('resolve', token),
        'before-interactive-callback': () => setNeedsTick(true),
        'error-callback': () => {
          settle('reject', new Error('unavailable'));
          return true;
        },
      });
    } else if (used) {
      // Each token only works once
      used = false;
      setNeedsTick(false);
      turnstile.reset(widget);
    }
    return turnstile;
  }

  return {
    // Get ahead of Send. Failing here is fine: getToken tries again.
    warmUp: () => start().catch(() => {}),

    // Rejects with 'tick' if the visitor has to tick the box first, or 'unavailable'
    async getToken() {
      const turnstile = await start();
      let token = turnstile.getResponse(widget);
      if (!token) {
        if (needsTick) throw new Error('tick');
        token = await new Promise((resolve, reject) => {
          waiting = { resolve, reject };
          setTimeout(() => reject(new Error('unavailable')), TIMEOUT);
        });
      }
      used = true;
      return token;
    },
  };
}
