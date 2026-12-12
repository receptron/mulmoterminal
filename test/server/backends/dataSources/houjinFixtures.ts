// Answers shaped as the Web-API's type=02 CSV. ROW_CURRENT is the sample in the overview spec
// (k-web-api-kinou-gaiyo.pdf, 2.3.1 case 1); the others follow its 30 columns.
export const ROW_CURRENT =
  '1,8040001999013,11,0,2017-05-09,2017-05-09,"株式会社商号変更後",,301,"千葉県","千葉市中央区","蘇我５丁目９番１号",,12,101,2600822,,,,,,,2015-10-05,1,,,,,,0';
export const ROW_PAST =
  '2,8040001999013,01,0,2015-10-05,2015-10-05,"株式会社商号変更前",,301,"千葉県","千葉市中央区","蘇我５丁目９番１号",,12,101,2600822,,,,,,,2015-10-05,0,,,,,,0';
export const ROW_CLOSED =
  '3,5111101000006,21,1,2020-04-01,2020-03-31,"株式会社合併消滅",,301,"東京都","千代田区","霞が関３丁目１番１号",,13,101,1000013,,,2020-03-31,11,8040001999013,"合併による解散",2015-10-05,1,Merged Co.,Tokyo,"Chiyoda-ku, 3-1-1 Kasumigaseki",,"ガッペイショウメツ",1';

export const answerCsv = (rows: string[], total = rows.length, divideSize = 1): string => [`2020-04-02,${total},1,${divideSize}`, ...rows, ""].join("\r\n");
