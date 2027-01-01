import {
  Art,
  Big,
  Card,
  ORANGE,
  SHARE_CARD_SIZE,
  Stats,
  fitSize,
  minText,
} from "./share-card";

export interface StreakNumbers {
  current: number;
  longest: number;
  activeDays: number;
}

const number = new Intl.NumberFormat("en-US");

/** The picture the streak widget saves: one huge number and a rocket. */
export function StreakCard({
  current,
  longest,
  activeDays,
  art = "/og/art/rocket-orange.png",
}: StreakNumbers & { art?: string }) {
  // No thousands comma: at this size it would hang into the next line.
  const days = String(current);
  // The words stop where the rocket's flame starts.
  const width = 560;
  return (
    <Card
      {...SHARE_CARD_SIZE}
      accent={ORANGE}
      ask="WHAT'S YOUR STREAK?"
      art={<Art src={art} height={568} style={{ left: 629, top: -17 }} />}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          position: "absolute",
          left: 48,
          top: 50,
          width,
          height: 462,
        }}
      >
        <Big size={fitSize(days, width, 400)} color={ORANGE}>
          {days}
        </Big>
        <Big size={fitSize("DAY STREAK", width, 152)}>DAY STREAK</Big>
        <Stats
          choices={[
            [
              { label: "LONGEST", value: number.format(longest) },
              { label: "ACTIVE DAYS", value: number.format(activeDays) },
            ],
          ]}
          width={width}
          max={92}
          min={minText(SHARE_CARD_SIZE)}
        />
      </div>
    </Card>
  );
}
