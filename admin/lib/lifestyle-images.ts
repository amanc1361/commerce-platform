export type LifestyleImage={
  url:string;
  alt:string;
  position:number;
  kind:"lifestyle";
};

const curatedLifestyleImages:Record<string,LifestyleImage[]>={
  "جارو-شارژی-دایسون-مدل-dyson-v15":[{
    url:"/campaign/product-dyson-v15.png",
    alt:"جارو شارژی دایسون V15 در فضای مدرن خاکستری خانه",
    position:-100,
    kind:"lifestyle"
  }],
  "اسپرسو-ساز-1-8-لیتری-نینجا-مدل-luxe-cafe-premier-es601":[{
    url:"/campaign/product-ninja-es601.png",
    alt:"اسپرسوساز نینجا ES601 در آشپزخانه مدرن خاکستری",
    position:-100,
    kind:"lifestyle"
  }],
  "ماشین-ظرفشویی-بوش-مدل-sms4hmi65":[{
    url:"/campaign/product-bosch-sms4hmi65.png",
    alt:"ماشین ظرفشویی بوش SMS4HMI65 در آشپزخانه مدرن",
    position:-100,
    kind:"lifestyle"
  }]
};

export function getLifestyleImages(slug:string):LifestyleImage[]{
  return curatedLifestyleImages[slug]||[];
}
