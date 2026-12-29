import { missingDirJa } from "./missingDir/ja";
import { launchMcpGroupsJa } from "./launchMcpGroups/ja";
import type { Messages } from "./messages";
import { usageViewJa } from "./usageView/ja";
import { automationsViewJa } from "./automationsView/ja";
import { overviewJa } from "./overview/ja";
import { blueprintsJa } from "./blueprints/ja";
import { tipsJa } from "./tips/ja";
import { commandPaletteJa } from "./commandPalette/ja";
import { terminalCopyModeJa } from "./terminalCopyMode/ja";
import { rowMenuJa } from "./rowMenu/ja";
import { focusModeJa } from "./focusMode/ja";
import { screenTabsJa } from "./screenTabs/ja";
import { requestTimeoutJa } from "./requestTimeout/ja";
import { appLauncherJa } from "./appLauncher/ja";
import { gridRestoreJa } from "./gridRestore/ja";
import { rosterStatusJa } from "./rosterStatus/ja";
import { noCellJa } from "./noCell/ja";
import { gridDeepLinkJa } from "./gridDeepLink/ja";
import { launchedBehindJa } from "./launchedBehind/ja";
import { leavingScreenJa } from "./leavingScreen/ja";
import { fileHistoryJa } from "./fileHistory/ja";
import { filesRecentJa } from "./filesRecent/ja";
import { dirConfigSaveJa } from "./dirConfigSave/ja";
import { releaseNotesJa } from "./releaseNotes/ja";
import { featureListJa } from "./featureList/ja";
import { whatsNewJa } from "./whatsNew/ja";
import { dirConfigOpenJa } from "./dirConfigOpen/ja";
import { dirSettingsFormJa } from "./dirSettingsForm/ja";
import { dirOrderJa } from "./dirOrder/ja";
import { themeEditorJa } from "./themeEditor/ja";
import { headerChipsJa } from "./headerChips/ja";
import { headerButtonsJa } from "./headerButtons/ja";
import { settingsControlsJa } from "./settingsControls/ja";
import { settingsHelpJa } from "./settingsHelp/ja";
import { dataSourcesJa } from "./dataSources/ja";
import { settingsTabLabelsJa } from "./settingsTabLabels/ja";
import { shortcutsJa } from "./shortcuts/ja";
import { filesTreeJa } from "./filesTree/ja";
import { previewCodeCopyJa } from "./previewCodeCopy/ja";
import { terminalHistoryJa } from "./terminalHistory/ja";
import { fileLinksJa } from "./fileLinks/ja";
import { skillsViewJa } from "./skillsView/ja";
import { libraryViewJa } from "./libraryView/ja";
import { processesViewJa } from "./processesView/ja";
import { githubBoardJa } from "./githubBoard/ja";
import { repoInsightsJa } from "./repoInsights/ja";
import { transcriptPaneJa } from "./transcriptPane/ja";
import { officeJa } from "./office/ja";

// 日本語。`Messages` は en.ts の形そのものなので、キーを一つ落とすと型エラーになる — 実行時に
// 英語へフォールバックして気づかない、という状態にはならない。
//
// セクション名（tabs.*）は英語のままのものがある。config.json のキー名や skill の名前と一対一で
// 対応していて、ガイドや README もその語で書かれているため、訳すと探し先が分かれる。
export const ja: Messages = {
  settings: {
    title: "設定",
    close: "閉じる",
    closeAria: "設定を閉じる",
    sectionsNav: "設定のセクション",
    sectionPicker: "設定のセクション",

    ...settingsTabLabelsJa,

    terminalKeys: {
      copyOnSelect: "選択が確定したらすぐコピーする",
      copyOnSelectTitle: "選ぶだけでコピー",
      copyOnSelectHint:
        "マウスの選択が確定した瞬間、キーを押さなくてもクリップボードに入ります。ハイライトしただけのつもりでもクリップボードが書き換わる、唯一の設定です。",
      questionPane: "質問にサイドペインから答える",
      questionPaneTitle: "質問ペイン",
      questionPaneHint:
        "セッションが質問してきたとき、選択肢をターミナル横のペインにボタンで出します。押すと、ターミナルに出ている実際のダイアログのキーを代わりに押すので、これまでどおりターミナル側で答えることもできます。",
      enterTitle: "Enter キー",
      enterHint:
        "ターミナル内の Claude Code が「送信」として読むバイト列です。お使いの Claude の設定に合わせてください。Claude セッションにだけ適用され、シェルの Enter は変わりません。",
      enterField: "Claude セッションで送信になるバイト列",
      modes: {
        cr: "Enter で送信、Option/Alt+Enter で改行（既定）",
        "esc-cr": "Option/Alt+Enter で送信、Enter で改行",
      },
    },

    shortcuts: shortcutsJa,

    surviving: {
      intro:
        "ターミナルはサーバより長生きするので、ここに出るのは以前の起動から動き続けているものです。{whatever}一覧に出ます — もう開かないディレクトリのものも、ここ以外のどの一覧にも出ないシェルも含みます。行を止めてもそのセッションが終わるだけで、トランスクリプトのある会話は後からそのディレクトリで再開できます。",
      whatever: "どのディレクトリのものでも",
      shellOrUnknown: "シェルまたは不明",
      unknownAgentTitle: "このキーに対応するエージェントの会話が記録されていません — シェル、ランチャのコマンド、あるいはこのサーバが辿れないエージェントです",
      lastActive: "最終アクティビティ {when}",
      loading: "生き延びたセッションを読み込み中…",
      failed: "読み込めませんでした — tmux が動いていない可能性があります。",
      unknownDir: "ディレクトリ不明",
      unknownDirTitle: "このサーバはどこで動いているかを一度も見ていません",
      notResumable: "再開不可",
      notResumableTitle: "これを再開できるものがディスク上にありません",
      doomed: "自動終了の対象",
      doomedTitle: "誰も使っておらず {days} 日間出力もありません — 次のスイープで終了されます",
      open: "● 使用中",
      openTitle: "ターミナルが掴んでいます — そちらで閉じてください",
      stopTitle: "このセッションを止める",
      stopAria: "{dir} のセッションを止める",
      stopAriaUnknown: "不明なディレクトリ",
      none: "なし — 以前のサーバから動いているものはありません。",
      reapStepper: "セッションを終了するまでのアイドル日数",
      reapUnit: " 日",
      sweepStepper: "スイープを繰り返す間隔",
      sweepUnit: " 時間",
      sweepHint: "保存値: {hours} 時間ごとに繰り返す。",
      sweepOffTitle: "保存値: サーバ起動時のみ。",
      sweepOffHint: "起動しっぱなしのサーバはその後二度と見に行きません — 繰り返すなら増やしてください。",
      sweepDisabledHint: "上でスイープ自体が無効なので、繰り返すものがありません。",
      sweepRunning: "このサーバーは {hours} 時間ごとにスイープを繰り返しています。",
      sweepRunningOff: "このサーバーは起動時に一度スイープするだけで、繰り返しません。",
      sweepPending: "上で保存した間隔はまだこのサーバーに届いていません。設定ファイルを読み直すか、再起動してください。",
      sweepNote: "ここで変えるとすぐに反映され、前回の片付けから数えます。",
      neverTitle: "自動では終了しません。",
      neverHint: "ここで止めるか、掴んでいるターミナルから終わらせるまで残ります。",
      reapHint: "誰も使っておらず、この日数だけ出力の無いセッションは{ended}。会話は残ります。0 にすると自動終了しません。",
      reapEnded: "次のスイープで終了されます",
    },

    sounds: {
      intro:
        "どの瞬間に鳴らすか、そしてそれぞれ何を鳴らすか。エージェントを何本も同時に動かすと通知はただの雑音になるので、要らないものはチェックを外してください。ツールバーのスピーカーボタンで一括して黙らせられます。",
      beepAria: "セッションが {kind} のときに鳴らす",
      soundFor: "{label} の音",
      playFor: "{label} の音を再生",
      default: "既定",
      defaultTitle: "既定",
      defaultHint:
        "は下で指定したファイルを鳴らします。空ならば組み込みのチャイムです。プリセットは一度取得したらこのマシンに保存されるので、オフラインでも鳴ります。",
      fileField: "通知音のファイル",
      browse: "参照…",
      useChime: "チャイムに戻す",
      useChimeTitle: "組み込みのチャイムを使う",
      outro:
        "ここで設定するのは全セッション共通の音です。スキルを使うと、プロジェクトごとの音、スマホにプッシュする瞬間、そのうちどれがあなたを起こすのか、まで決められます。",
      configure: "通知を設定する…",
      kinds: {
        finished: "ターンが終わった",
        waiting: "あなたを待っている",
        "command-done": "コマンドが終わった",
        "command-failed": "コマンドが失敗した",
        "session-exited": "セッションが終了した",
        "worker-failed": "バックグラウンドの処理が失敗した",
        "pr-ci-failed": "PR の CI が落ちた",
      },
      help: {
        finished: "エージェントが返信し、その出力がまだ読まれていない",
        waiting: "権限の確認や質問で止まった",
        "command-done": "Run セルのコマンドが正常終了した",
        "command-failed": "Run セルのコマンドがエラー終了した、または起動しなかった",
        "session-exited": "セッションのターミナルが終わった（自分でセルを閉じた場合も含む）",
        "worker-failed": "バックグラウンドの処理が終わらないまま落ちた — 画面にターミナルが無いので、これ以外に知らせるものがありません",
        "pr-ci-failed": "ディレクトリの PR が赤くなった。ポーリングしているのがロスターなので、ロスターが画面にあるときだけ分かります",
      },
    },

    ...settingsHelpJa,
    ...dataSourcesJa,

    push: {
      intro:
        "バックグラウンドの処理が終わったとき、登録済みのデバイスにプッシュを送ります。{remoteHost} 接続が必要です — そのサインインが通知の認証を兼ねているため、接続中しか送られません。",
      remoteHost: "RemoteHost",
      master: "デバイスに Web Push を送る",
      masterLabel: "デバイスに通知する",
      whichMoments: "プッシュする価値のある瞬間:",
      kindAria: "セッションが {kind} のときにプッシュ",
      kinds: {
        finished: "ターンが終わった",
        waiting: "あなたを待っている",
      },
      help: {
        finished: "エージェントが返信し、その出力がまだ読まれていない",
        waiting: "権限の確認や質問で止まった。プロンプトごとに 1 回鳴るので、よく聞いてくるタスクはよくプッシュします",
      },
    },

    github: {
      issueComments: "セルが着手した issue にコメントする",
      issueCommentsTitle: "issue に着手したことを書く",
      issueCommentsHint:
        "コメントは 1 つだけで、着手時に投稿し、PR が開いたとき・マージされたときに編集します。作業ディレクトリ名（パスではなくフォルダ名）を書くので、2 つのターミナルが同じ issue に二重着手しません。{gh}（または {glab}）のログインが必要です。",
      prFooter: "作成した PR の末尾にクローン名を書く",
      prFooterHint: "本文の最後に {line} の 1 行を足します。横に並んだ複数のクローンのどれで作業したかが PR から分かります。",
      gitlabTitle: "セルフホストの GitLab",
      gitlabHint:
        "URL を見てもそのホストがどの forge かは分からないので、ここで宣言すると {glab} でリポジトリを読みます。{authCommand} が必要です。すぐに有効になります。",
      gitlabField: "セルフホストの GitLab ホストを追加",
    },

    sessions: {
      summary: "返信をまとめで終わらせる",
      summaryHint:
        "何を頼まれ、何ができて、何ができなかったか、を規則として書かせます。グリッドのための機能です — 後からセルに戻ったとき、これが無いとセッション全体をスクロールしないと分かりません。これ以降に開始したセッションに適用され、ディレクトリ自身の {dirFile} が優先されます。",
      digest: "決定事項のダイジェストを残す",
      digestTitle: "このプロジェクトで決めたことのダイジェストを残す",
      digestHint: "エージェントが「もう決まっていること」を聞き直す前に読める Markdown ファイルです。{dir} の下に書き出します。",
      worklog: "開発作業ログを定期的に残す",
      worklogHint:
        "保存した作業ディレクトリ全体の最近の作業を、週ごとの wiki ページにまとめます。実行のたびに LLM セッションを起動するのでトークンを消費します。",
      worklogInterval: "実行間隔:",
      worklogStepper: "開発作業ログの間隔",
      systemTasks: "組み込みの定期タスク",
      systemTasksHint:
        "フィードの更新とカレンダーの同期は 1 時間ごと、インサイトの更新は 6 時間ごとに実行され、切らない限り有効です。切り替えはすぐに反映されます。",
      feedRefresh: "コレクションとフィードを更新する",
      feedRefreshHint:
        "RSS/JSON フィードを取得し、スキル連動のコレクション更新を発行します。対象はワークスペースと保存済みの各プロジェクトディレクトリです。フィードを 1 つも登録していなければ何もしません。",
      calendarSync: "Google カレンダーを同期する",
      calendarSyncHint: "Google カレンダーを宣言しているコレクションに、変更されたイベントを取り込みます。アカウントを接続するまでは何もしません。",
      repoInsights: "リポジトリのインサイトを更新する",
      repoInsightsHint: "6 時間ごとに、インサイトを一度開いたリポジトリへ GitHub の新しい動きを読み込みます。一度も開いていなければ何もしません。",
      remoteServer: "実験機能: サーバは別のマシンで動いている",
      remoteServerHint:
        "SSH トンネルでつないでいるサーバ向け。サーバの画面で動いてしまう操作（ファイルを選ぶダイアログ、ファイルマネージャ、アプリ、Google のサインイン）を隠すか理由を出し、ドロップしたファイルは常にアップロードします。すぐに効きます。起動スクリプトは次の起動から読みます。",
    },

    launchers: {
      intro:
        "グリッドのセルで動かせる対話コマンドなら何でも — 開発サーバ、REPL、git の UI、モデルのブリッジなど。セルのディレクトリで、書いたとおりのコマンドが永続ターミナルとして動きます。例: {labelExample} → {commandExample}。",
      notAnAgent: "エージェントを起動したいときは、空のセルの Agent Picker を使ってください。ランチャではセッションに必要なものが何も付きません。",
      labelField: "ランチャのラベル",
      labelPlaceholder: "ラベル",
      commandField: "ランチャのコマンド",
      commandPlaceholder: "コマンド（例: $SHELL）",
    },

    quickCommands: {
      intro:
        "よく送る言い回しを、スマホのターミナル表示にチップとして並べます。タップすると入力欄に入るだけで、送信ボタンを押すまで送られません。ラベルはチップの見た目なので短くしてください。例: {labelExample} → {textExample}。どれもチェックしなければ全種類に出ます。合うものだけチェックすることもできます — {gitStatus} はシェル用で、Claude 用ではありません。",
      labelField: "定型文のラベル",
      labelPlaceholder: "ラベル",
      textField: "定型文の本文",
      textPlaceholder: "入力欄に入れる文字列（例: PR作って）",
      offerTo: "出す相手:",
      offerToAgent: "{agent} のセッションに出す",
      offerToNone: "（未チェック = 全種類）",
    },

    mcp: {
      intro:
        "{singleView}の Claude セッションが読み込む HTTP MCP サーバです（組み込みの GUI ツールに加えて）。{idKey} がサーバ名、{urlKey} が streamable-HTTP のエンドポイント。Docker サンドボックスでは {localhost} の URL は自動的に {dockerHost} 経由になります。次の Claude セッションから有効になります。",
      singleView: "単一ビュー",
      idField: "MCP サーバの id",
      idPlaceholder: "id（例: weather）",
      urlField: "MCP サーバの URL",
      urlPlaceholder: "https://… または http://localhost:PORT/mcp",
    },

    headerChrome: {
      intro:
        "ターミナルのヘッダーに並ぶ操作ボタンと表示チップです。グローバルには{buttons}・{chips}があります。プロジェクト側は自分の {dirFile} で id 単位に追加・置換できるので、実際に出るのは両者をマージしたものです。",
      builtInButtons: "組み込みのボタン",
      noButtons: "ボタンなし（すべて削除済み）",
      someButtons: "ボタン {count} 個",
      builtInChips: "組み込みのチップ",
      noChips: "チップなし（すべて削除済み）",
      someChips: "チップ {count} 個",
      setUp: "ヘッダーのボタンを設定する…",
      sendButton: "各ターミナルの送るボタン",
      sendButtonHint:
        "ターミナルのヘッダー2段目に、最後の1往復を同じリポの別のエージェントのターミナルへ送るボタンを出します。ボタンには相手の名前が出ます。相手がいるときだけ表示されます。",
    },

    models: {
      intro:
        "セッションを動かせる Anthropic 互換のバックエンドです（{configFile} の {providersKey} から）。ディレクトリごとに {dirFile} の {providerKey} / {modelKey} で固定できます。API キーは環境変数に置き、設定ファイルには書きません。",
      modelCount: "モデル {count} 個",
      keyIn: "キーは {env}",
      notReady: "使用不可",
      notInPicker: "ピッカーに出ません",
      ready: "使用可",
      noProviders: "未設定 — セッションは組み込みの既定で動きます。",
      customTitle: "自分のやり方で Claude Code を起動する",
      customIntro:
        "— ビルトインのエージェントや Shell と並んで Agent Picker に出ます。ランチャではありません: Claude Code 自身の引数がコマンドの後ろに付くので、他の Claude セッションと同じように再開・コスト表示・GUI ツールが効きます。",
      noCustomAgents: "未設定。",
      accountsTitle: "2 つ目以降の契約",
      accountsIntro:
        "— Claude Code や Codex の別のログインを、それぞれ専用の設定ディレクトリで使います。新しいセルは起動画面からアカウントを選んで始められ、そのセルのヘッダーにアカウント名が出ます。セッションは、始めたときのアカウントのまま動き続けます。",
      noAccounts: "未設定 — すべてのセルが既定のログインで動きます。",
      addBackend: "バックエンドを追加する…",
    },

    common: {
      add: "追加",
      remove: "{name} を削除",
      limits: {
        full: "いっぱいです（{max} 件まで）。追加するには、先に一つ消してください。",
        label: "ラベルが長すぎます（{max} 文字まで）。",
        command: "コマンドが長すぎます（{max} 文字まで）。",
        text: "本文が長すぎます（{max} 文字まで）。",
      },
    },

    dirAppearance: {
      intro:
        "{skill} スキルを起動すると、ディレクトリの見た目と並び — 名前バッジ、アイコン、色、ターミナルのパレット、グリッド上の位置 — を設定できます。実際に開いているディレクトリを起点に、既存の設定を読み、まだ何も無いものにも同じ流儀で付けます。",
      configure: "見た目を設定する…",
      favicon: "プロジェクト自身の favicon を使う",
      faviconHint:
        "{iconKey} を設定していないディレクトリは、そのリポジトリが既に持っている画像（{svg}、{png}、web manifest）を表示します。要らないプロジェクトは自分の {dirFile} に {iconFalse} と書きます。こちらの設定はそれを上書きしません。",
    },

    dirSettings: {
      intro:
        "各ディレクトリの {dirFile} が実際に何をしているか。行を開くと、効いている値と、アプリが捨てたキー・認識しないキーが見えます。効かなかった設定は、これを見るまでは「そもそも書いていない」のと見分けが付きません。",
      outro: "ここに出るのは「どこがおかしいか」です。スキルは同じものを読んで理由を説明し、直すか、そのキーを持つスキルへ案内します。",
      explain: "設定を説明してもらう…",
    },

    google: {
      intro:
        "Google アカウントを連携すると、{tool} ツールとスマホから{calendar}の予定を読み書きできます。サインインは新しいタブで開き、{thisMachine}で完了するので、ここのブラウザを使ってください。リモート接続越しなら代わりに {cli} を実行します。この連携は MulmoClaude と共有されます。",
      calendar: "カレンダー",
      thisMachine: "このマシン",
      checking: "確認中…",
      pending: "ブラウザでの許可を待っています…",
      linked: "連携済み",
      notLinked: "未連携",
      signIn: "Google でサインイン",
      unlink: "連携を解除",
      confirmUnlink: "この Google アカウントの連携を解除しますか？ もう一度サインインするまで、MulmoTerminal はカレンダーにアクセスできなくなります。",
      secretMissing:
        "~/.secrets に OAuth のクライアントシークレットが見つかりません。デスクトップ クライアントの client_secret_*.json をそこに置くとサインインできます。使えるなら GCP 設定不要のブローカー連携でも構いません。",
      secretAmbiguous: "~/.secrets に client_secret_*.json が複数あります。1 つだけ残してください。",
    },

    prRepos: {
      intro: "横断{view}ビューが open な PR を一覧するリポジトリです。{gh} のログインを使います。形式は {format}。",
      view: "プルリクエスト",
      field: "リポジトリを追加（owner/repo）",
    },

    skillLaunch: {
      hint: "設定はエージェントが代わりに書きます。いくつか質問したうえで、設定ファイルを書き換えます。",
    },

    skillConfirm: {
      title: "エージェントに設定してもらいますか？",
      what: "グリッドに新しいターミナルが 1 つ開き、そこで {agent} が動きます。いくつか質問したうえで、設定ファイルを書き換えます。",
      howToStop: "やめるときは、そのターミナルを閉じるボタンで閉じてください。そこでセッションは終わります。設定はツールバーからいつでも開き直せます。",
      launchWith: "起動するのは",
      launchWithAria: "この skill を動かすエージェント — コレクション発のチャットと同じ設定",
      cancel: "キャンセル",
      start: "開始",
    },

    version: {
      label: "バージョン",
      commit: "コミット {sha}",
    },

    voice: {
      intro:
        "音声入力で話す言語です。マイクが想定していない言語で話すと、想定された言語に{translated}返ってきます — ブラウザの言語のままにせず、実際に話す言語を選んでください。",
      translated: "翻訳されて",
      picker: "音声入力の言語",
      browserLanguage: "ブラウザの言語にあわせる",
      detect: "話した内容から判定する",
      always: "常にこの言語",
    },

    stepper: {
      decrease: "{label}を減らす",
      increase: "{label}を増やす",
    },

    theme: {
      missing: "選択中のテーマ {id} が定義されていません。{configFile} の {themesKey} に追加するか、下から選んでください。それまで選択は保持されます。",
      intro:
        "あるものから選びます。自作の配色は {configFile} の {themesKey} に置くと、組み込みのテーマの隣に出ます。スキルはパレット・写真・ブランドカラーから配色を書き起こし、コントラストも確認します。",
      group: "テーマ",
      create: "テーマを作る…",
    },

    font: {
      intro:
        "すべてのターミナルが使う CSS の font-family スタックです。CJK の表示が崩れるとき（先頭のフォントに日本語グリフが無いと文字単位でフォールバックし、行が揃わなくなります）はここを直します。空欄なら組み込みのスタック。ディレクトリごとに {dirFile} の {key} で固定できます。",
      field: "ターミナルの font-family スタック",
      apply: "適用",
      invalid:
        "フォントスタックとして解釈できません。名前はカンマ区切りで — {example}。CSS の構文文字や閉じていない引用符は拒否します。1 つ壊れているだけで宣言全体が無効になるためです。",
      hint: "適用した瞬間に開いているターミナルが再フィットします — フォントが変われば文字送り幅も変わり、そのままではグリッドがキャンバスとずれるためです。総称ファミリを書かなかった場合は {mono} が末尾に足されるので、どれにも一致しないスタックでも等幅にフォールバックします。",
    },

    fontSize: {
      stepper: "ターミナルの文字サイズ",
      hint: "このブラウザのすべてのターミナルに適用されます。ディレクトリごとに {dirFile} の {key} で固定できます。",
    },

    scroll: {
      stepper: "ターミナルのスクロール量",
      hint: "ホイール 1 ノッチ、あるいはトラックパッドの 1 スワイプでターミナルがどれだけ動くか（1× が既定）。Mac のトラックパッドの 2 本指スクロールで読んでいた場所を通り過ぎてしまうなら下げてください。ブラウザごとの設定で、シェルのスクロールバックにも Claude Code のような全画面アプリにも効きます。",
      returnLabel: "送信したら最新の出力に戻る",
      returnHint:
        "Enter（や送信ボタン）を押すと、スクロールして上を見ていたターミナルが普通のターミナルと同じように一番下へ戻ります。シェルは元からこの挙動ですが、Claude Code のような全画面エージェントは自前でスクロール位置を持つため戻りません。この設定はそのスクロールをちょうど巻き戻します。ターンの実行中も読んでいる場所に留まりたいならオフにしてください。",
    },

    toolbarPins: {
      intro:
        "ピン留めしたコレクションやフィードを、ツールバーの Grid / Collections の隣に置けます。Collections を開いて上端の行から探す代わりに、一手で開けます。選べるのは {max} 件まで。1 件も選ばなければツールバーは今までのままです。",
      empty: "まだ何もピン留めされていません。先に Collections を開いてコレクションやフィードをピン留めしてください。ここに並ぶのはピン留めしたものです。",
      unavailable:
        "ピン留めの一覧が利用できません（{error}）。そのためここに出せるものがありません。ツールバーは今まで出していたものをそのまま表示します。復旧してから開き直してください。",
      full: "上限は {max} 件です。増やすにはどれかを外してください。数件を超えると、ツールバーが元から載せているものを押し出します。",
    },

    gridHeader: {
      intro: "グリッドの上のバーが一目で伝えること。",
      loadAverage: "このマシンの load average を表示する",
      loadAverageTitle: "Load average",
      loadAverageHint:
        "セッションを動かしているマシンの負荷を、コア数に対する % で表示します。100% は全コアに実行待ちがある状態で、ここからエージェントを足すと今動いているものが遅くなります。100% で琥珀色、200% で赤。load average を持たないホスト（Windows）では、この設定にかかわらず何も出ません。",
      searchBox: "上段の中央に検索欄を出す",
      searchBoxTitle: "検索欄",
      searchBoxHint: "上の段の中央に、どの画面でも、コマンドパレットを開く検索欄を出します。コマンドのボタンやキーで開くのと同じパレットです。既定はオフです。",
    },

    waitingRows: {
      intro:
        "拡大したセルの横に出る一覧で、エージェントが{waiting}行 — 権限の確認や質問 — は琥珀色のリングが付いて点滅します。単に{finished}行は緑で静止します。オフにすると色はそのままで動きだけ止まります。OS が「視差効果を減らす」設定のときは元から点滅しません。",
      waiting: "あなたを待っている",
      finished: "終わっただけの",
      blink: "待っている行を点滅させる",
      compact: "コンパクト表示（見出しとセッション名だけ）",
      idleOneLine: "待機の行を 1 行に縮める（セッション名だけ）",
      stove: "行の上に、プロジェクトごとのコンロを出す（2 つ以上開いているとき）",
      linesTitle: "1 行あたりの行数",
      linesHint: "各行をどこまで表示してから打ち切るか。増やすほど 1 つを読みやすくなり、画面に収まるセッション数は減ります。",
      fields: {
        summary: "サマリ",
        prompt: "あなたの入力",
        response: "直近の返信",
      },
      steppers: {
        summary: "サマリの行数",
        prompt: "あなたの入力の行数",
        response: "直近の返信の行数",
      },
    },

    cost: {
      intro:
        "{pricing}（入力・出力・キャッシュのトークン）から算出した、このプロジェクトの推定額です。実際の請求とは異なることがあり、定額プラン（Max）の利用は反映されません。Today / Month はこのプロジェクトのセッションを合算します。",
      pricing: "公開されているモデル別価格",
      group: "推定コスト",
      groupTitle: "公開されているモデル別価格からの推定です。実際の請求とは異なることがあります。",
      session: "セッション",
      today: "今日",
      month: "今月",
      failed: "コストの推定を読み込めませんでした。",
      unpriced: "価格が分からないモデルを使ったターンがあり、この推定からは除外されています。",
    },

    quit: {
      description:
        "このマシンで動いている MulmoTerminal サーバを終了します。このタブを閉じてもサーバは止まりません。起動したターミナルに戻らずに止める手段がここです。",
      // Message-function form, which skips vue-i18n's message compiler: the literal `@` in
      // `mulmoterminal@latest` would otherwise be read as a linked-message reference, the compiler
      // throws, and the whole section renders as nothing.
      restartHint: () => "もう一度起動するには、ターミナルで `npx mulmoterminal@latest` を実行してください。",
      button: "MulmoTerminal を終了",
      confirmBody: "サーバが停止し、このページは動かなくなります。グリッド上のターミナルは画面から消えます。",
      sessionsNote:
        "Ctrl+C と同じです。tmux が入っていればエージェントのセッションは動き続け、次回起動時に「再起動を生き延びたセッション」に出ます。無ければサーバと一緒に終わります。",
      confirmButton: "終了する",
      cancel: "キャンセル",
      stopping: "終了しています…",
      failed: "サーバを停止できませんでした。",
      stoppedTitle: "MulmoTerminal を終了しました",
      stoppedBody: "このタブは閉じて構いません。",
    },

    language: {
      intro:
        "このアプリ自身のボタンやラベルの言語です。配色と同じくブラウザごとに保存されるので、スマホと PC で別々にできます。エージェントが書く内容やターミナルの表示は変わりません。",
      picker: "このアプリの言語",
      auto: "ブラウザの言語にあわせる",
      autoResolved: "このブラウザは {locale} を要求しているので、{label} で表示されます。",
      partial:
        "いまのところ訳されているのは、設定画面、グリッドに出るステータス語、そしてすべてのボタンのツールチップと読み上げの文言です。ほかの画面の文言は英語のままです。",
    },
  },

  // グリッドとロスターに出続けるステータス語（#2182）。画面に出ている時間が最も長い文字列。
  //
  // どのグループもコンポーネント側では `Record<状態, キー>` として引く。状態名からキーを組み立て
  // ない、というのがここの要点で、`AttentionStatus` / `WorkPhase` / `PrPhase` に値を足したとき
  // 「ここに名前を書くまでコンパイルが通らない」を保つため（#1894）。
  // A cell header's two view menus: what happened in the session, and the tools around it.
  // The account mark on a rotated cell opens this menu (#2950).
  accountSwitch: {
    title: "このセッションを別の契約へ移す",
    hint: "クリックすると、このセッションを別の契約へ移せます",
    explain: "選んだ契約でセッションを再起動し、同じ会話を続けます。実行中のやり取りは止まります。",
    weekLeft: "今週あと {percent}",
    atLimit: "上限に達しています",
  },
  cellMenu: {
    history: "履歴",
    tools: "道具",
    canvasUnavailable: "このディレクトリでは描画用の MCP が無効です。ランチャーで Canvas を有効にして、このセルを再起動してください",
    items: {
      prompts: { label: "送ったプロンプト", detail: "このセッションで自分が打ち込んだ指示" },
      transcript: { label: "会話", detail: "自分の指示とエージェントの返事の全文" },
      timeline: { label: "作業の履歴", detail: "エージェントがしたこと（読んだファイル、実行したコマンド）を時刻順に" },
      library: { label: "ライブラリで開く", detail: "この会話をライブラリで（探す・ピン留め・名前を変える）" },
      tools: { label: "使ったツール", detail: "エージェントが呼んだツールと、その結果" },
      canvas: { label: "キャンバス", detail: "エージェントが描いたグラフ・文書・カード" },
      collections: { label: "コレクション", detail: "このフォルダのコレクション" },
      talk: { label: "ほかのターミナルと話す…", detail: "最後のやり取りを取り込む、1 往復やり取りする、円卓を始める" },
      restart: { label: "エージェントを再起動", detail: "同じ会話のまま、エージェントを起動し直します" },
    },
  },
  status: {
    ...rosterStatusJa,
    work: {
      planning: "計画中",
      implementing: "編集中",
    },
    cell: {
      blocked: "入力が必要",
      done: "完了 — 確認",
      working: "実行中…",
      idle: "待機",
      background: "裏で作業中…",
    },
    cellMissedNotify: "{label}（通知音を鳴らせなかったため見逃しました）",

    // `label` は GitHub 側の語のまま。PR ページ自身がその語を使っていて、バッジに訳語を入れる幅が
    // なく、バッジと GitHub を突き合わせられること自体が役目のため。`title` / `state` は文章なので訳す。
    // `title` は単独で使う語、`state` は既に PR を名指しした場所で使う語で、混ぜると
    // `PR #2689 · PR — CI running` になる（#1235）。
    pr: {
      draft: { label: "draft", title: "下書きの PR", state: "下書き" },
      "ci-failing": { label: "CI fail", title: "PR — CI 失敗", state: "CI 失敗" },
      "changes-requested": { label: "changes", title: "PR — 変更要求", state: "変更要求" },
      "ci-running": { label: "CI…", title: "PR — CI 実行中", state: "CI 実行中" },
      ready: { label: "ready", title: "マージ可能な PR", state: "マージ可能" },
      merged: { label: "merged", title: "PR はマージ済み", state: "マージ済み" },
      closed: { label: "closed", title: "PR はクローズ済み", state: "クローズ済み" },
    },
  },

  issueStart: {
    agentLabel: "Issue の開始に使う",
    accountLabel: "アカウント",
    defaultLogin: "既定のログイン",
    notInstalled: "{agent}（未インストール）",
    runsAtOnce: "{agent} は起動するとすぐ Issue の本文を実行します。Issue を書ける人なら誰でも、その動きを左右できます。",
    runsAtOnceAutoApproved:
      "{agent} は起動するとすぐ Issue の本文を実行し、ツールの使用も自動で承認します。Issue を書ける人なら誰でも、その動きを左右できます。",
  },

  missingDir: missingDirJa,

  launch: {
    dirSuggestions: "一致するフォルダ",
    resumeFilterAria: "会話を絞り込む",
    resumeFilterPlaceholder: "題名で絞り込む",
    resumeNoMatch: "一致する会話がありません",
    presetFilterAria: "最近のディレクトリを絞り込む",
    presetFilterPlaceholder: "名前かパスで絞り込む",
    presetNoMatch: "一致するディレクトリがありません",
    ...launchMcpGroupsJa,
    mcpGroupsNextStart: "このフォルダで次に起動するターミナルから効きます。いま開いているセルは起動したときのツールのままなので、開き直してください。",
    agentUnavailable: {
      missing: "{agent} はこのマシンにインストールされていないため、ここでは起動できません。",
      noSuchPath: "{agent} のコマンドの指定先にファイルがないため、起動できません。",
      notExecutable: "{agent} のコマンドは見つかりましたが、実行できません。",
      installGuide: "インストール方法",
      restartNote: "対応したら MulmoTerminal を再起動してください。",
    },
  },

  // 2打のショートカットが2打目を待っている間に出す案内（#2265）。
  commandPalette: commandPaletteJa,
  // The path menu's file items. Its repository section stays in the forge's own words.
  prefixKeys: { waiting: "{key} のあとに押すキー:", cancel: "Esc で取り消し" },
  terminal: terminalCopyModeJa,
  sortMenu: {
    trigger: "セルの並び順：{mode}",
    title: "セルの並び順",
    modes: {
      auto: { label: "対応待ちを先に", detail: "あなたの対応が必要なセルが上に来ます" },
      manual: { label: "手動", detail: "自分で並べます。一覧では行の見出しをドラッグ、または各セルの移動ボタンで" },
      priority: { label: "プロジェクトの優先度", detail: "各プロジェクトの .mulmoterminal.json の orderPriority が小さい順" },
    },
    custom: { detail: "config.json の gridOrders で定義した並び順", missing: "gridOrders にもうありません。手動で並べた順のままです" },
  },
  featureMenu: {
    trigger: "その他の機能",
    title: "機能",
    items: {
      rooms: { label: "Rooms", detail: "端末どうしの円卓の会話" },
      blueprints: { label: "設計図", detail: "テンプレートからアプリや文書を段階的に作る" },
      library: { label: "ライブラリ", detail: "Claude の会話をすべて探せて、そのまま再開できる" },
      skills: { label: "Skills", detail: "~/.claude/skills と各フォルダのスキルを一覧・検索" },
      processes: { label: "プロセス", detail: "各セッションで動いているプロセスと、消せる worktree" },
      worklog: { label: "Worklog", detail: "wiki にある開発作業ログ（#worklog）" },
      usage: { label: "使用量", detail: "この数週間に何へ使ったか（週・プロジェクト・エージェント別）と、ローテーションの各トークンの残り" },
      automations: { label: "自動化", detail: "定期的に動くタスクと、その実行結果" },
    },
  },
  usageView: usageViewJa,
  ...automationsViewJa,
  ...overviewJa,
  rowMenu: rowMenuJa,
  fileOutline: {
    button: "見出し",
    tip: "このファイルの見出し（選ぶとそこへ移動）",
    empty: "このファイルには見出しがありません。",
  },
  whatsNew: whatsNewJa,
  fileHistory: fileHistoryJa,
  filesRecent: filesRecentJa,
  dirConfigSave: dirConfigSaveJa,
  releaseNotes: releaseNotesJa,
  featureList: featureListJa,
  dirConfigOpen: dirConfigOpenJa,
  dirSettingsForm: dirSettingsFormJa,
  dirOrder: dirOrderJa,
  themeEditor: themeEditorJa,
  headerChips: headerChipsJa,
  headerButtons: headerButtonsJa,
  focusMode: focusModeJa,
  screenTabs: screenTabsJa,
  requestTimeout: requestTimeoutJa,
  appLauncher: appLauncherJa,
  gridRestore: gridRestoreJa,
  noCell: noCellJa,
  gridDeepLink: gridDeepLinkJa,
  launchedBehind: launchedBehindJa,
  leavingScreen: leavingScreenJa,
  settingsControls: settingsControlsJa,
  ...filesTreeJa,
  ...previewCodeCopyJa,
  ...terminalHistoryJa,
  ...fileLinksJa,
  ...skillsViewJa,
  ...libraryViewJa,
  ...processesViewJa,
  ...githubBoardJa,
  ...repoInsightsJa,
  ...transcriptPaneJa,
  ...officeJa,
  tips: tipsJa,
  blueprints: blueprintsJa,
};
