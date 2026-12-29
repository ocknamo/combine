# combine

シンプルな Nostr クライアント。複数の Nostr サービスを「組み合わせて」作られています。

![combine](public/logo.png)

## 構成サービス

| 機能 | サービス | 連携方法 |
| --- | --- | --- |
| 署名（パスキー） | [Nosskey](https://nosskey.app) | [nosskey-iframe](https://github.com/ocknamo/nosskey-sdk) による iframe 埋め込み |
| 投稿エディタ | [eHagaki](https://lokuyow.github.io/ehagaki/) | ホスト済み Web Component (`ehagaki-composer`) |
| 投稿一覧（タイムライン・通知・プロフィール・検索） | [nostr-cache](https://github.com/ocknamo/nostr-cache) | ホスト済み Web Components (`nostr-timeline` / `nostr-follow-timeline`) |
| 個別投稿表示 | [nostr-cache](https://github.com/ocknamo/nostr-cache) | ホスト済み Web Component (`nostr-post`) |
| 投稿の全文検索 | [nomi](https://github.com/ocknamo/nomi) | NIP-50 の検索リレー (`wss://search.ocknamo.com`) に直接問い合わせる |
| イベント取得のキャッシュ | [nostr-cache](https://github.com/ocknamo/nostr-cache) | ブラウザ内リレーを全ビューの手前に透過キャッシュとして挟む |
| Zap | [anyzap](https://github.com/Lokuyow/anyzap) | npm パッケージのダイアログ (`openZapDialog`) |
| プロフィール表示 | [Nostr Web Components](https://github.com/TsukemonoGit/nostr-web-components) | Web Components (`nostr-profile`) |

秘密鍵はこのアプリに渡りません。署名は nosskey.app の iframe の中だけで起き、そこが独自の同意ダイアログでゲートします。
eHagaki は combine が `window.nostr` に生やす NIP-07 シム（`src/lib/nip07.ts`）越しに署名を頼みます。
ただし Web Component なので eHagaki のコードは combine と同じページで動きます（DOM・storage には届きます）。

## 機能

- パスキーログイン（Nosskey iframe / NIP-07 互換）
- ホームタイムライン（フォロー中 / グローバル切り替え）
  - 「フォロー中」は `nostr-follow-timeline` が kind 3 の取得とキャッシュまで担当する
  - 「フォロー中」は投稿（kind 1）に加えてリポスト（kind 6）も出る。アクションボタンは
    通知タブと同じく元の投稿に効く。「グローバル」は kind 1 のみ
  - タブのタップだけでなく、横スワイプでも切り替わる（`src/lib/swipe.ts`）。
    縦スクロールの誤検知を避けるため、しきい値は広めに取ってある
- 投稿一覧はすべて同じ nostr-cache の埋め込み
  - ホームも通知もプロフィールの投稿も検索結果も `src/lib/components/TimelineEmbed.svelte`
    1 つで描く。ホームの「フォロー中」だけ `nostr-follow-timeline` に pubkey を渡し、
    ほかは `nostr-timeline` に NIP-01 フィルタ（グローバルは kinds / limit）を渡す形。
    メディア・引用・メンションの扱い、テーマ変数、投稿下のアクションボタンが全ビューで揃う
  - キャッシュはこれとは別の話。下記の透過キャッシュはウィジェットに寄せる前から
    全ビューに効いている
  - 画像（本文の添付・アバター・OGP サムネイル）は画像最適化プロキシ経由で読み込める。
    `image-proxy` にプロキシの URL を渡すと、表示する大きさに縮めた WebP が返る
    （動画・音声・カスタム絵文字は対象外。プロキシが失敗した画像はウィジェットが
    元の URL で読み直す）。**URL はビルド時の `VITE_IMAGE_PROXY` から取り、
    未設定なら書かれた URL から直接読み込む**（下記）
- 全ビューの透過キャッシュ
  - nostr-cache がブラウザ内リレーを上流リレーの手前に挟むため、2 回目以降の表示は
    IndexedDB のキャッシュから即座に描画される
  - タイムラインだけでなく、通知・プロフィール・検索も同じキャッシュを通る。
    ブラウザ内リレーは `globalThis.WebSocket` を差し替えて 1 つの URL への接続だけを
    横取りする仕組みなので、`nostr-timeline` / `nostr-post` は自分でリレーを掴んで、
    Nostr Web Components（`nostr-profile`）は接続先をその URL に向けることで載る
    （どちらも内部は rx-nostr）
  - プロフィール（kind 0）は 1 時間の鮮度ウィンドウが効き、Header とプロフィール画面が
    同じ pubkey を取り直さなくなる
  - nostr-cache に到達できない環境では自動的に上流リレー直結へフォールバックする
- アウトボックスモデル（NIP-65）
  - ブラウザ内リレーが著者の kind 10002 を引いて宛先を決める（nostr-cache の既定で有効。
    combine 側の設定は無い）。読み込みは著者の write リレーから、メンション・返信は相手の
    read リレーからも取りに行き、投稿・リポスト・リアクションは本人の write リレーと
    言及した相手の read リレーにも流れる
  - ユーザーの read リレー（`getRelays()`）は、10002 を出していない著者などのフォールバックになる
  - **閲覧者のブラウザは、インデックスリレー（`wss://purplepag.es` など 3 本）と、表示する
    著者・相手のリレーにも接続する**
- 投稿へのアクション（返信・リポスト・リアクション・Zap・共有・詳細）
  - 埋め込みウィジェットの各投稿の下にアイコンボタンが並ぶ。nostr-cache の `actions` 属性で
    描画され、タップは `nostr-timeline:action` として届く（`src/lib/postRef.ts` /
    `src/lib/postAction.ts`）。一覧（ホーム・通知・プロフィール・検索結果）と個別投稿画面の
    本体に出る（個別投稿画面では「詳細」を除いた 5 つ。返信ツリーの各返信には出ない）
  - **返信**は eHagaki の投稿画面を返信先つきで開く。押した投稿を `nevent1…`（著者つき）に
    して `composeContext` に置き、compose タブへ移ると `ComposeView` が `setContext({ reply })`
    に流す（`src/lib/composeContext.svelte.ts`）
  - **リポスト**は combine 自身が kind 6（kind 1 以外は kind 16 ＋ `k` タグ。NIP-18）を組み立て、
    Nosskey で署名して**ブラウザ内リレー 1 本**へ publish する（`src/lib/repost.ts` /
    `src/lib/publish.ts`）。nostr-cache は write-through なので、受けたイベントを
    IndexedDB に入れて `OK` を返し、上流リレーへはリレー自身が流す。キャッシュに載る分、
    自分の画面にはリレーから返ってくるのを待たずに出る。ブラウザ内リレーが無い環境では
    読み込みと同じくフォールバックし、ユーザーの write リレーへ直接送る
    （`getRelays()` の write リレーはここで初めて使われる）。
    確認は nosskey.app の同意ダイアログが兼ねる
  - **リアクション**は combine 自身が kind 7（content は `+`。`e` / `p` に加えて反応先の kind を
    `k` タグで持つ。NIP-25）を組み立て、リポストと同じ経路で署名・publish する
    （`src/lib/reaction.ts`。署名と送信は両者で共通の `src/lib/publishOwn.ts`）。
    絵文字は選べず、押せば `+` が飛ぶ（nostr-cache が ⭐ として集計するので、ボタンも `star`）
  - **Zap** は anyzap のダイアログを開く（`src/lib/zap.ts`）。宛先のウォレットの解決・金額と
    コメントの入力・インボイスの表示（QR / ウォレットアプリ / WebLN）・着金の確認・届いた Zap の
    一覧まで anyzap が受け持ち、combine は対象を渡して zap request（kind 9734）に署名するだけ。
    匿名でも送れる（そのときは署名を求めない）。ユーザー詳細画面のボタンからは、その人自身へ送る
    - anyzap は押されたときに初めて読み込む
    - リレーへはキャッシュを通さず anyzap が直接つなぐ。**閲覧者のブラウザは、anyzap の既定の
      リレー・宛先のリレー・宛先のライトニングアドレスのサーバーにも接続する**（ダイアログを
      開いたときだけ）
    - ダイアログは `showModal()` で開くので、Nosskey の同意画面もモーダルの `<dialog>` に
      載せてある（`src/lib/auth.svelte.ts`）。ただの fixed な要素だと裏に隠れて押せない
  - **共有**は個別投稿画面の URL（`…#/post/note1…`）を `navigator.share` へ。無い環境では
    クリップボードへ（プロフィールの共有と同じ `src/lib/share.ts`）
  - 通知タブのリポスト・リアクション・Zap では、そのイベント自体ではなく `e` タグの指す
    元の投稿が対象になる（返信・リポスト・リアクション・Zap・共有・詳細のいずれも）
  - ボタンの定義は一覧全体で 1 つなので、「リポスト済み」「リアクション済み」の表示や
    投稿ごとの無効化はできない（個別投稿画面のリアクション集計には、押した分も載る）
- 個別投稿画面（`#/post/<note1 / nevent1 / naddr1 / hex>`）
  - `nostr-post` が本文を省略なしで描画し、リアクション（kind 7）を絵文字ごとに集計して並べる
  - 一覧の各投稿に出る「詳細」ボタンから開く（上記のアクション行）
  - アイコンは Material Symbols（`material-icons="outlined"`）。nostr-cache が
    Google Fonts から該当スタイルシートを読み込む
  - **本文中に埋め込まれた引用投稿のカードをタップしても、その投稿の画面が開く**。
    nostr-cache の `note-action` 属性で押せるようになり、タップは「詳細」ボタンと同じ
    `nostr-timeline:action` として、引用された側のイベントを載せて届く（`src/lib/postRef.ts`）
  - 一覧（ホーム・通知・プロフィール・検索結果）だけでなく、個別投稿画面の本体と返信ツリーの
    中にある引用カードでも効くので、引用をたどって次々に開いていける
- ユーザー詳細画面（`#/user/<npub / nprofile / hex>`）
  - **投稿カードのアイコン・表示名をタップすると、その人の画面が開く**。nostr-cache の
    `author-action` 属性で押せるようになり、タップは投稿の「詳細」ボタンと同じ
    `nostr-timeline:action` として、押された人の pubkey 付きで届く（`src/lib/postRef.ts`）
  - ホーム・通知・検索結果・プロフィールの投稿一覧に加えて、個別投稿画面の本体と
    返信ツリーの各返信でも効く
  - 中身はプロフィール画面と同じ（プロフィールカード・その人の投稿一覧・npub コピー・共有）。
    鍵の管理とログアウトが出るかは、どの経路で開いたかではなく**誰のページか**で決まる
    （自分のアイコンをタップして開いた `#/user/<自分>` は自分のページなので出る。
    そのときは戻るバーの見出しも「あなた」になる）
- 投稿・返信・引用（eHagaki の Web Component 埋め込み）
  - 返信先・引用先は投稿カードの「返信」ボタンから入るほか、パネルに note1 / nevent1 を
    直接入れても設定できる
  - 要素は compose タブに初めて入ったときに組み立て、以後は保持する。数 MB のエディタなので
    アプリ起動時には読み込まない（`src/lib/components/ComposeView.svelte`）
  - 下書き・設定は combine のオリジンに保存される。ログアウトすると消す
  - エディタの見た目は combine のパレットに揃う（`--ehagaki-*`）
  - eHagaki 側のログインは自動（`auto-login`）。combine でログインしていれば追加のタップは要らない
  - エディタの接続先も**ブラウザ内リレー 1 本**（`relays`）。プロフィールや返信・引用先の
    プレビューは combine と同じキャッシュから出て、投稿はそのリレーが保存して上流へ流す。
    タイムラインの表示・リポスト・リアクションと同じ経路（`src/lib/ehagakiComposer.ts`）
- 通知（メンション・リポスト・リアクション・Zap）
- プロフィール表示・自分の投稿一覧・npub コピー
- フォロー / フォロー解除（ユーザー詳細画面のボタン。kind 3）
  - kind 3 は**全置換**なので、押すたびに上流リレーから最新のフォローリストを取り直し、
    それをベースに p タグを 1 つだけ足し引きする。`content` と p 以外のタグ、relay hint や
    petname はそのまま持ち越す（`src/lib/contacts.ts`）
  - 取得はブラウザ内キャッシュを**通さない**。kind 3 の鮮度を combine 側から指定できず、
    古いリストを掴むとその差分が全員フォロー解除になる（`src/lib/contactsFetch.ts`）
  - 1 本もリレーが答えなければ publish しない。複数のリレーが揃って「無い」と答えたときだけ、
    確認を出したうえで新しいリストを作る
  - 送り先はブラウザ内リレーに加えて**本人の write リレー**にも直接送る。読みと書きの
    リレーが違う人でも、フォローリストが本人の write リレーに載る
  - フォローすると「フォロー中」タイムラインは作り直される。要素は kind 3 を組み立て時に
    一度だけ読むので、そうしないと変更が画面に出ない（キャッシュに載っているので安い）
- プロフィール編集（自分のプロフィール画面の編集ボタン → `#/profile/edit`。kind 0）
  - 名前・表示名・自己紹介・アイコン/バナー画像・ウェブサイト・NIP-05・ライトニングアドレス
  - kind 0 も**全置換**なので、保存時に上流リレーから最新を取り直し、**変更したフィールドだけ**を
    当てる。combine が扱わないキーとタグはそのまま持ち越す（`src/lib/profileMeta.ts`）。
    取得はフォローと同じくキャッシュを通さない（`src/lib/replaceableFetch.ts`）
  - 1 本もリレーが答えなければ保存しない。見つからないときは複数のリレーが揃って「無い」と
    答えたときだけ新規作成にする
  - 画像は eHagaki の `uploadFile()` でアップロードできる（ユーザーが eHagaki に設定した
    アップロード先・認証を使う）。渡す前に combine 側で縮小・再エンコードして、EXIF
    （位置情報など）を必ず落とす（`src/lib/imagePrep.ts`）。要素は投稿タブのものを使うので、
    アップロード時は投稿タブを開かなくても裏で組み立てる（`src/lib/composerUpload.ts`）
- プロフィールの共有（`navigator.share`、無い環境ではリンクをクリップボードへ）
- 検索（キーワードの全文検索 / ハッシュタグ / npub / nprofile / NIP-05。note1 / nevent1 / naddr1 は
  個別投稿画面へ遷移。振り分けは `src/lib/searchQuery.ts`）
  - キーワードは NIP-50 の検索リレー（[nomi](https://search.ocknamo.com/)）に問い合わせる
    （`src/lib/noteSearch.ts`）。空白区切りは AND、`猫 protocol:nostr` のような nomi の書き方も
    そのまま使える。`#タグ` 1 つだけのときは従来どおり `#t` での検索
  - 全文検索では、他の SNS から転送された投稿（NIP-48）を既定で除く。結果の上のチェックボックスで
    切り替えられ、選択はブラウザに残る。検索語に `protocol:` / `bridged:` があればそちらに従う
  - 結果は関連度の上位 100 件（リレーの上限）を新しい順に並べる。続きのページは無い
  - 検索語は URL に載る（`#/search/<検索語>`）。結果から投稿を開いて戻ると、読んでいた位置に戻る
- シングルカラム・モバイルファーストのレスポンシブデザイン
  - ナビゲーションは画面幅で入れ替わる。狭いうちは下のタブバー、900px 以上では
    アプリ列の左に丸いアイコンボタンのサイドメニュー（`src/lib/components/SideMenu.svelte`）。
    行き先とアイコン、タップ時の挙動は両方で共通（`src/lib/navTabs.ts` / `src/lib/navClick.ts`）
  - 表示中のホームタブをもう一度タップすると、タイムラインの先頭までスクロールで戻る

## 開発

```bash
npm install
npm run dev          # 開発サーバー
npm run build        # 本番ビルド
npm run check        # svelte-check + tsc
npm run lint         # biome
npm run format       # biome フォーマット
npm run test         # vitest（workers/ogp のテストもここで走る）
```

`workers/ogp` はリンクカード用の CORS プロキシ（Cloudflare Workers。`GET /ogp?url=…` に
対象ページの HTML を返す）。OGP タグを読むのは埋め込みウィジェット側で、combine はこの URL を
`ogp-proxy` 属性として渡すだけ。契約と設計は `workers/ogp/README.md`。
デプロイ単位が別なので依存も別にしてある。

渡す URL はビルド時の `VITE_OGP_PROXY` から取る。**未設定ならリンクカードは出ない**
（属性ごと付けない）——既定のプロキシは無く、各デプロイが自分の Worker を使う前提。

```bash
VITE_OGP_PROXY=http://localhost:8787/ogp npm run dev   # 手元の Worker に向ける
```

GitHub Pages 向けには、リポジトリ変数 `VITE_OGP_PROXY` を設定するとデプロイに乗る
（`.github/workflows/deploy.yml`）。

画像も同じ 3 か所に `image-proxy` 属性で画像最適化プロキシを渡す。URL を組み立てるのは
ウィジェット側（`{proxy}/width=…,quality=…,format=webp/{元の画像 URL}`）で、combine が渡すのは
プロキシの URL だけ。これもビルド時の `VITE_IMAGE_PROXY` から取り、**未設定なら
画像は書かれた URL から直接読み込む**（属性ごと付けない）——ソースに既定値は置かない。
全閲覧者の画像通信がどのホストを通るかはデプロイの判断で、URL は CD 側から渡す。

```bash
VITE_IMAGE_PROXY=https://images.example.com/image npm run dev
```

GitHub Pages 向けは `VITE_OGP_PROXY` と同じくリポジトリ変数 `VITE_IMAGE_PROXY`
（`.github/workflows/deploy.yml`）。URL として読めない値は属性ごと付けない＝直接読み込みで、
クエリやフラグメントを持つ URL は、後ろに続くリサイズ指定と元 URL を飲み込むので受け付けない。

```bash
cd workers/ogp
npm install
npm run dev          # http://localhost:8787/ogp?url=…
npm run typecheck
npm run deploy       # 要 wrangler login
```

## ライセンス

MIT
