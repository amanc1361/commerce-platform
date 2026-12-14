import Image from "next/image";
import Link from "next/link";
import "./collection.css";

const picks = [
  {title:"تازه‌های فروشگاه", description:"جدیدترین انتخاب‌ها را ببینید", image:"/assets/commerce-mark.svg", url:"/shop"},
  {title:"انتخاب شما", description:"کالاهای دلخواهتان را پیدا کنید", image:"/assets/commerce-mark.svg", url:"/shop"},
] as const;

export default function Collection(){
  return <section className="collection">
    <h1 className="collectionHeading">ویترین فروشگاه</h1>
    <div className="collectionGrid">
      {picks.map((card,index)=>(
        <Link key={index} className="collectionTile" href={card.url}>
          <Image className="collectionPhoto" src={card.image} width={148} height={148} alt={card.title}/>
          <h2 className="collectionTitle">{card.title}</h2>
          <p className="collectionBody">{card.description}</p>
        </Link>
      ))}
    </div>
  </section>;
}
