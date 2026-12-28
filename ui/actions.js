// What the sheep does by itself, each of which can be turned off in the settings. The names are what the brain asks for.
export const ACTIONS = {
  "ポインター": {
    follow: ["ポインターに付いてくる", "オフの時は、近くからドラッグすると連れて歩けます"],
    aside: ["ポインターに重なったら、どく"],
    twirl: ["左右になでると、よろこんで踊る"],
    dizzy: ["素早く振ると、目を回す"],
    loading: ["ポインターが待ち状態の間、いっしょに待つ"],
  },
  "ボタンとホイール": {
    slapLeft: ["左クリックで、ぺちっとたたく"],
    slapRight: ["右クリックで、ぺちっとたたく"],
    call: ["中クリックで、メェ〜と鳴く"],
    roll: ["ホイールで、でんぐり返し"],
    tug: ["ドラッグすると、両手でつかまる"],
  },
  "キーボード": {
    type: ["文字を打つと、いっしょにキーボードをたたく", "押した回数だけを見ます。何を打ったかは記録しません"],
  },
  "放っておいた時": {
    sit: ["座る"],
    sleep: ["眠る"],
  },
};
