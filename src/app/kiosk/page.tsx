import PlayScreen from "@/components/PlayScreen";

export default function KioskPage() {
  // Client boots playlist itself — avoids SSR/Suspense hang on TV
  return <PlayScreen id="" muted kiosk initialVideos={[]} />;
}
