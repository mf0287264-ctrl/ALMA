import ChallengeRoomClient from "@/components/challenges/ChallengeRoomClient";

export const metadata = { title: "Live Challenge · ALMA" };

export default async function ChallengePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ChallengeRoomClient roomId={id} />;
}
