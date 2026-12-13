// 改札機シミュレータ  |  Google Apps Script（V8）
// 同梱のデータフォルダをマイドライブにアップロードしてから、checkInstallation_ を一度実行。
// ファイル名と SHA-256 はビルドごとに固定。ウェブからファイル名や URL を指定させない。
const DATA_ = __DATA__;

function doGet() {
  return HtmlService.createHtmlOutput(clientHtml_())
    .setTitle("改札機シミュレータ")
    .addMetaTag("viewport", "width=device-width, initial-scale=1");
}

function findPart_(hash) {
  const name = 'gate-' + hash + '.txt';
  const files = DriveApp.getFilesByName(name);
  while (files.hasNext()) {
    const file = files.next();
    if (!file.isTrashed() && file.getSize() <= 2000000) return file;
  }
  throw new Error('マイドライブに ' + name + ' が見つかりません。データフォルダのアップロードを確認してください。');
}

function getModelPart(model, index) {
  if (typeof model !== 'string' || !Object.prototype.hasOwnProperty.call(DATA_, model) ||
      !Number.isInteger(index) || index < 0 || index >= DATA_[model].length) {
    throw new Error('機種またはデータ番号が正しくありません。');
  }
  const hash = DATA_[model][index];
  const content = findPart_(hash).getBlob().getDataAsString('UTF-8');
  const actual = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, content, Utilities.Charset.UTF_8)
    .map(b => ('0' + (b & 255).toString(16)).slice(-2)).join('');
  if (actual !== hash) throw new Error('データが破損しています。元のファイルを再アップロードしてください。');
  return content;
}

// ウェブアプリの公開前にエディタで実行。末尾の _ によりブラウザからの呼び出しは不可。
function checkInstallation_() {
  for (const model of Object.keys(DATA_)) {
    DATA_[model].forEach((_, i) => getModelPart(model, i));
    console.log(model + '  データ確認済み');
  }
  console.log('全3機種の確認が完了しました。');
}

function clientHtml_() {
  return __HTML__;
}
