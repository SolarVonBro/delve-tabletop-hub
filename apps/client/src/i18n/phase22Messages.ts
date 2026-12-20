import type { MessageDictionary } from '@delve/shared';

/** Phase 22: internet play — connection routes and quality, join progress, clear errors. */
export const phase22MessagesRu: MessageDictionary = {
  net: {
    rtt: '{ms} мс',
    route: {
      host: 'Мастер',
      lan: 'Локальная сеть',
      direct: 'Напрямую',
      turn: 'Через TURN',
      relay: 'Через сервер',
      local: 'На этом устройстве',
    },
    routeHint: {
      host: 'Это компьютер мастера: игра идёт отсюда.',
      lan: 'Вы в одной сети с мастером — самая быстрая связь.',
      direct: 'Прямое соединение с мастером через интернет (P2P).',
      turn: 'Роутер не пускает прямое соединение, данные идут через ретранслятор TURN. Работает так же надёжно, чуть медленнее.',
      relay:
        'Прямое соединение заблокировано сетью, данные идут через сервер связи. Ходы доходят медленнее, но игра работает.',
      local: 'Игра запущена на этом устройстве.',
    },
    quality: {
      good: 'Связь отличная',
      fair: 'Связь средняя',
      poor: 'Связь плохая',
      offline: 'Не в сети',
    },
    state: {
      idle: 'Не подключено',
      connecting: 'Подключение',
      connected: 'Подключено',
      reconnecting: 'Переподключение',
      disconnected: 'Отключено',
      failed: 'Связь потеряна',
    },
    phase: {
      signaling: 'Подключаюсь к серверу связи…',
      room: 'Ищу игру по коду…',
      host: 'Игра найдена, жду мастера…',
      lan: 'Проверяю локальную сеть мастера…',
      webrtc: 'Устанавливаю соединение с мастером…',
      relay: 'Прямое соединение недоступно, подключаюсь через сервер…',
      connected: 'Соединение установлено',
    },
    banner: {
      reconnecting: 'Связь с мастером прервалась — переподключаюсь…',
      failed: 'Не удалось восстановить связь с мастером',
      retry: 'Переподключиться',
    },
    dialog: {
      title: 'Связь с мастером',
      route: 'Маршрут',
      delay: 'Задержка',
    },
    invite: {
      anyNetwork: 'Игроки смогут войти по ссылке из любой сети',
      viaServer: 'Сервер связи: {host}',
      otherServer: 'Другой сервер',
      noServer:
        'Сервер связи не настроен: по ссылке смогут войти только игроки из вашей локальной сети. Укажите сервер ниже или в Настройках → «Игра через интернет».',
      serverHint: 'Оставьте пустым для игры только в локальной сети.',
      state: {
        online: 'Доступна через интернет',
        reconnecting: 'Связь с сервером восстанавливается…',
        lan: 'Только локальная сеть',
      },
      turnOn: 'TURN включён',
      turnOff: 'Без TURN',
      turnOnHint:
        'Игроки за строгим NAT (мобильный интернет, офисные сети) подключатся через ретранслятор TURN.',
      turnOffHint:
        'Ретранслятор TURN не настроен: игроки за строгим NAT подключатся через сервер связи, чуть медленнее.',
    },
  },
  app: {
    invite: {
      signalingUrlLabel: 'Сервер связи',
      signalingUrlPlaceholder: 'wss://… или адрес сервера',
    },
    join: {
      signalingLabel: 'Сервер связи',
      signalingPlaceholder: 'wss://… или адрес сервера',
      errors: {
        HOST_OFFLINE:
          'Мастер ещё не открыл игру или потерял связь. Подождите немного и нажмите «Повторить».',
        NO_TRANSPORT:
          'Не удалось соединиться с мастером ни напрямую, ни через сервер. Проверьте интернет и попробуйте ещё раз.',
        ROOM_NOT_FOUND:
          'Игра с этим кодом сейчас не открыта. Проверьте код или попросите мастера заново открыть приглашение.',
        ROOM_FULL: 'В игре уже максимальное число игроков.',
        INVALID_ROOM_CODE:
          'Код игры выглядит так: DLV-8F2K. Проверьте его или вставьте ссылку целиком.',
        SIGNALING_UNREACHABLE:
          'Сервер связи не отвечает. Проверьте интернет; если мастер дал адрес своего сервера — проверьте его.',
        SIGNALING_TIMEOUT: 'Сервер связи отвечает слишком долго. Попробуйте ещё раз через минуту.',
        NO_SIGNALING:
          'Для входа через интернет нужен сервер связи. Откройте ссылку-приглашение мастера целиком или укажите сервер.',
      },
    },
    settings: {
      internetHeading: 'Игра через интернет',
      signalingLabel: 'Сервер связи',
      signalingHint:
        'Помогает игрокам из разных сетей найти друг друга; сама игра идёт напрямую между компьютерами. Пусто — встроенный сервер.',
      signalingBuiltIn: 'Встроенный: {host}',
      signalingNone: 'Встроенный сервер в этой сборке не задан',
      signalingCheck: 'Проверить',
      signalingOk: 'Сервер отвечает за {ms} мс',
      signalingOkTurn: 'Сервер отвечает за {ms} мс, TURN включён',
      signalingFail: 'Сервер не отвечает: {error}',
      signalingReset: 'Сбросить',
    },
    help: {
      articles: {
        connectingPlayers: {
          title: 'Подключение игроков (LAN и интернет)',
          tags: 'сеть, lan, интернет, qr, игроки, вход, ссылка, код',
          body: 'Откройте игровое меню (логотип слева вверху или Esc) и выберите «Пригласить игроков», затем «Открыть игру». Отправьте игрокам ссылку или код вида DLV-8F2K: ссылка работает из любой сети — дома, с мобильного интернета, из офиса, — ничего настраивать не нужно. В одной сети с десктоп-приложением можно открыть локальную ссылку или отсканировать QR-код. На экране входа игрок выбирает себя из списка, вводит пароль или входит через аккаунт Delve.',
        },
        internetTrouble: {
          title: 'Связь через интернет: значки и проблемы',
          tags: 'интернет, связь, задержка, turn, p2p, сервер, nat, переподключение, ошибка',
          body: 'Полоски рядом с игроком показывают качество связи: три зелёные — отлично, две жёлтые — средне, одна красная — плохо. Подпись говорит, как идут данные: «Локальная сеть», «Напрямую» (P2P), «Через TURN» (роутер не пускает прямое соединение) или «Через сервер» (сеть блокирует WebRTC; работает медленнее). Если связь пропала, клиент игрока сам переподключается и догоняет все изменения — страницу перезагружать не нужно. Ошибка «Игра с этим кодом сейчас не открыта» значит, что мастер ещё не нажал «Открыть игру» или закрыл её. «Сервер связи не отвечает» — проблема с интернетом или с адресом своего сервера (Настройки → «Игра через интернет»). Голос и видео приложение не передаёт: используйте Discord или другой мессенджер.',
        },
      },
    },
  },
};

export const phase22MessagesEn: MessageDictionary = {
  net: {
    rtt: '{ms} ms',
    route: {
      host: 'Game master',
      lan: 'Local network',
      direct: 'Direct',
      turn: 'Via TURN',
      relay: 'Via server',
      local: 'This device',
    },
    routeHint: {
      host: 'This is the GM computer: the game runs here.',
      lan: 'You share a network with the GM — the fastest link.',
      direct: 'Direct connection to the GM over the internet (P2P).',
      turn: 'Your router blocks a direct connection, so data goes through a TURN relay. Just as reliable, slightly slower.',
      relay:
        'The network blocks direct connections, so data goes through the signaling server. Moves arrive slower, but the game works.',
      local: 'The game runs on this device.',
    },
    quality: {
      good: 'Excellent connection',
      fair: 'Fair connection',
      poor: 'Poor connection',
      offline: 'Offline',
    },
    state: {
      idle: 'Not connected',
      connecting: 'Connecting',
      connected: 'Connected',
      reconnecting: 'Reconnecting',
      disconnected: 'Disconnected',
      failed: 'Connection lost',
    },
    phase: {
      signaling: 'Reaching the signaling server…',
      room: 'Looking up the game code…',
      host: 'Game found, waiting for the GM…',
      lan: "Trying the GM's local network…",
      webrtc: 'Connecting to the GM…',
      relay: 'No direct connection, connecting through the server…',
      connected: 'Connected',
    },
    banner: {
      reconnecting: 'Lost connection to the GM — reconnecting…',
      failed: 'Could not restore the connection to the GM',
      retry: 'Reconnect',
    },
    dialog: {
      title: 'Connection to the GM',
      route: 'Route',
      delay: 'Delay',
    },
    invite: {
      anyNetwork: 'Players can join from any network with the link',
      viaServer: 'Signaling server: {host}',
      otherServer: 'Other server',
      noServer:
        'No signaling server configured: only players on your local network can use the link. Enter a server below or in Settings → "Internet play".',
      serverHint: 'Leave empty to play on the local network only.',
      state: {
        online: 'Reachable over the internet',
        reconnecting: 'Reconnecting to the signaling server…',
        lan: 'Local network only',
      },
      turnOn: 'TURN on',
      turnOff: 'No TURN',
      turnOnHint:
        'Players behind strict NAT (mobile data, office networks) connect through a TURN relay.',
      turnOffHint:
        'No TURN relay configured: players behind strict NAT connect through the signaling server, a bit slower.',
    },
  },
  app: {
    invite: {
      signalingUrlLabel: 'Signaling server',
      signalingUrlPlaceholder: 'wss://… or server address',
    },
    join: {
      signalingLabel: 'Signaling server',
      signalingPlaceholder: 'wss://… or server address',
      errors: {
        HOST_OFFLINE:
          'The GM has not opened the game yet or lost connection. Wait a moment and press "Retry".',
        NO_TRANSPORT:
          'Could not connect to the GM directly or through the server. Check your internet and try again.',
        ROOM_NOT_FOUND:
          'No game is open with this code. Check the code or ask the GM to open the invite again.',
        ROOM_FULL: 'The game already has the maximum number of players.',
        INVALID_ROOM_CODE: 'A game code looks like DLV-8F2K. Check it or paste the whole link.',
        SIGNALING_UNREACHABLE:
          "The signaling server does not answer. Check your internet; if the GM gave you their own server's address, check it.",
        SIGNALING_TIMEOUT: 'The signaling server is too slow to answer. Try again in a minute.',
        NO_SIGNALING:
          "Joining over the internet needs a signaling server. Open the GM's whole invite link or enter a server.",
      },
    },
    settings: {
      internetHeading: 'Internet play',
      signalingLabel: 'Signaling server',
      signalingHint:
        'Helps players on different networks find each other; the game itself flows directly between computers. Empty — the built-in server.',
      signalingBuiltIn: 'Built-in: {host}',
      signalingNone: 'This build has no built-in server',
      signalingCheck: 'Check',
      signalingOk: 'Server answers in {ms} ms',
      signalingOkTurn: 'Server answers in {ms} ms, TURN on',
      signalingFail: 'Server does not answer: {error}',
      signalingReset: 'Reset',
    },
    help: {
      articles: {
        connectingPlayers: {
          title: 'Connecting players (LAN & internet)',
          tags: 'network, lan, internet, qr, players, join, link, code',
          body: 'Open the game menu (top-left logo or Esc), choose "Invite players", then "Open game". Send players the link or a code like DLV-8F2K: the link works from any network — home, mobile data, office — with nothing to configure. On the same network as the desktop app players can open the local link or scan the QR code. On the join screen they pick their seat, enter a password, or sign in with Delve.',
        },
        internetTrouble: {
          title: 'Internet connection: icons and problems',
          tags: 'internet, connection, latency, turn, p2p, server, nat, reconnect, error',
          body: 'The bars next to a player show connection quality: three green — excellent, two yellow — fair, one red — poor. The label says how data flows: "Local network", "Direct" (P2P), "Via TURN" (the router blocks a direct connection) or "Via server" (the network blocks WebRTC; slower). If the connection drops, the player\'s client reconnects by itself and catches up on every change — no page reload needed. "No game is open with this code" means the GM has not pressed "Open game" yet or closed it. "The signaling server does not answer" points to the internet connection or to your own server address (Settings → "Internet play"). The app carries no voice or video: use Discord or another messenger.',
        },
      },
    },
  },
};
