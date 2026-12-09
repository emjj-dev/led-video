import UploadManager from "@/components/UploadManager";
import { getLanIPv4 } from "@/lib/network";

export default function Home() {
  const lanIp = getLanIPv4();
  return <UploadManager lanIp={lanIp} />;
}
