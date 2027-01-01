// What the sheep does by itself, each of which can be turned off in the settings. The names are what the brain asks for.
export const ACTIONS = {
  "ポインター": {
    follow: ["ポインターに付いてくる", "オフの時は、近くからドラッグすると連れて歩けます"],
    aside: ["ポインターに重なったら、どく"],
    twirl: ["左右になでると、よろこんで踊る"],
    dizzy: ["素早く振ると、目を回す", "そのあとはその場にとどまり、お散歩もしません。ポインターでシープくんの上を通ると、また付いてきます"],
    loading: ["ポインターが待ち状態の間、いっしょに待つ"],
  },
  "ボタンとホイール": {
    slapLeft: ["左クリックで、ぺちっとたたく"],
    slapRight: ["右クリックで、ぺちっとたたく"],
    call: ["中クリックで、メェ〜と鳴く"],
    roll: ["ホイールで、でんぐり返し"],
    tug: ["ドラッグすると、両手でつかまる"],
    select: ["テキストを選択する間は、少し離れて待つ", "ポインターが I の形の時や、PowerShell などのターミナルの文字の部分で始めたドラッグを、テキストの選択とみなします"],
  },
  "キーボード": {
    type: ["文字を打つと、いっしょにキーボードをたたく", "押した回数だけを見ます。何を打ったかは記録しません"],
    dodge: ["打っている文字に重なったら、どく", "文字カーソルの位置だけを見ます。位置が分からないアプリでは、どきません"],
  },
  "放っておいた時": {
    sit: ["座る"],
    sleep: ["眠る"],
    stroll: ["お散歩する", "30 秒ほど操作がないと、歩いたり走ったり、気まぐれに動いたりします。音は出しません。全画面表示の間は休みます"],
  },
};
// What it does now and then on a stroll, whatever is set for the same moves above. Turned off as "stroll:roll" and so on.
export const ON_STROLL = { roll: "でんぐり返し", twirl: "踊る", call: "鳴くまね", type: "キーボード", dizzy: "目を回す" };
