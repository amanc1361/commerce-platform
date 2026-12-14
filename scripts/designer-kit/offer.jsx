export default function Offer() {
  const title = "انتخاب هفته";
  return (
    <section className="offer">
      <h2>{title}</h2>
      <a href="/shop">
        <picture>
          <source media="(max-width: 640px)" srcSet="/assets/commerce-mark.svg" />
          <img width={128} height={128} src="/assets/commerce-mark.svg" alt="فروشگاه" />
        </picture>
        دیدن محصولات
      </a>
    </section>
  );
}
