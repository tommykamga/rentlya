import AdCard from "./AdCard";

interface Props {
  className?: string;
}

export default function PropertiesListAdCard({ className }: Props) {
  return <AdCard placement="properties_list_bottom" className={className} />;
}
