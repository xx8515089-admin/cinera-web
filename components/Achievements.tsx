import { translate } from "../lib/messages";
import { Head } from "./UI";

// Flutter uses this design preview until account achievements are available.
const awards = [
  ["first_episode", "First Episode", "Watch your first episode"],
  ["binge_watcher", "Binge Watcher", "Watch 3 episodes in a row"],
  ["season_complete", "Season Complete", "Finish an entire series"],
  ["seven_day_streak", "Seven-Day Streak", "Watch for 7 days"],
  ["heart_collector", "Heart Collector", "Save 10 favorite series"],
  ["story_veteran", "Story Veteran", "Finish 10 series"],
];
const saved = 10, goal = 25;

export default function Achievements() {
  return <section className="achievements">
    <Head title={translate("Achievements")} />
    <div className="achievementContent">
      <h2>{translate("Your progress")}</h2>
      <div className="achievementCard">
        <img src="/images/achievement_progress.png" alt="" />
        <div><strong>{awards.length} {translate("badges earned")}</strong><p>{translate("Keep the stories going.")}</p></div>
      </div>
      <div className="awardHeading"><h2>{translate("Awards")}</h2><p>{awards.length} {translate("of 24 unlocked")}</p></div>
      <ul className="awardGrid">{awards.map(([art, title, description]) =>
        <li key={art}>
          <img src={"/images/achievement_" + art + ".png"} alt={art === "heart_collector" ? translate("New award") : ""} />
          <strong>{translate(title)}</strong><p>{translate(description)}</p>
        </li>)}</ul>
      <h2>{translate("Next milestone")}</h2>
      <div className="achievementCard">
        <img src="/images/achievement_milestone.png" alt="" />
        <div><div className="milestoneCount"><strong>{translate("Save")} {goal} {translate("series")}</strong><span>{saved} / {goal}</span></div>
          <progress aria-label={translate("Series saved")} max={goal} value={saved} />
        </div>
      </div>
    </div>
  </section>;
}
