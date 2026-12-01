export default function StoreCoinArt({ coins = 0, size }: { coins?: number; size?: number }) {
  const artwork = coins >= 5000 ? "pile-large" : coins >= 1000 ? "pile-small" : "v1";
  return <img src={"/images/store/store-choice-silver-c-" + artwork + ".webp"} alt="" width={size} height={size} />;
}
