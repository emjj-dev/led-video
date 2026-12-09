import UploadManager from "@/components/UploadManager";

export default function Home() {
  // Don't pass server LAN IP — it mismatches browser origin on Vercel (React #418)
  return <UploadManager />;
}
