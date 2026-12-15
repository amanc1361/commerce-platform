"use client";
import {Swiper, SwiperSlide} from "swiper/react";
import {Navigation, Pagination} from "swiper/modules";
import "swiper/css";
import "swiper/css/navigation";
import "swiper/css/pagination";
import "./swiper-demo.css";

const picks=[
  {image:"/pilot/home-1.svg",title:"تازه‌های خانه",href:"/products",text:"چیدمان این هفته"},
  {image:"/pilot/home-2.svg",title:"انتخاب امروز",href:"/products",text:"رنگ‌های ملایم"},
  {image:"/pilot/home-3.svg",title:"پیشنهاد ویژه",href:"/products",text:"برای خانهٔ شما"}
];

export default function Offers(){
  return <Swiper className="offers" dir="rtl" modules={[Navigation,Pagination]}
    navigation pagination={{clickable:true}} speed={350} spaceBetween={18}
    slidesPerView={1} breakpoints={{800:{slidesPerView:2,spaceBetween:24}}}>
    {picks.map(item=><SwiperSlide key={item.image}>
      <a className="offer" href={item.href}>
        <img className="photo" src={item.image} alt={item.title}/>
        <h2 className="heading">{item.title}</h2>
        <p className="description">{item.text}</p>
      </a>
    </SwiperSlide>)}
  </Swiper>;
}
