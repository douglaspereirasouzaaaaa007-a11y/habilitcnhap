import sealImage from "@/assets/bom-condutor.webp";

const BomCondutorSeal = ({ size = 70 }: { size?: number }) => (
  <img
    src={sealImage}
    alt="Selo Bom Condutor — Ministério dos Transportes"
    width={size}
    height={size}
    className="block object-contain"
    style={{ width: size, height: size }}
    draggable={false}
  />
);

export default BomCondutorSeal;
