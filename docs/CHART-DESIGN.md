# Weather explorer design references

The first panel prototype gave the middle half of 2026 first-pull temperatures
about 10 vertical pixels on desktop. Those mornings span roughly 53–59°F,
while the full year spans 41.9–67.2°F. The chart used a 30–80°F axis in a
104-pixel strip with 20 pixels reserved for margins.

Three examples from r/dataisbeautiful informed the second round of previews.
The tuition and IMDb posts appear in the subreddit’s
[Top, All Time feed](https://www.reddit.com/r/dataisbeautiful/top/?t=all).

| Reference | What we can use for Morning Ultimate |
| --- | --- |
| [College tuition versus inflation](https://www.reddit.com/r/dataisbeautiful/comments/hni7zy/us_college_tuition_fees_vs_overall_inflation_oc/) | The author used monthly values so the annual tuition hikes showed up as steps. For temperature, keep each first pull visible, give it enough height to resolve changes of a few degrees, and hold the selected year's scale steady while scrubbing. |
| [Birthday frequency](https://www.reddit.com/r/dataisbeautiful/comments/i99jnm/birthday_frequency_graphic_featured_in_todays_new/) | Colors make groups of dates legible at a glance. Readers also called out how easily the color direction could be misread. In the weather strips, use an explicitly labeled cold-to-warm scale and give calendar space to scheduled mornings and documented exceptions. |
| [Worst Episode Ever?](https://www.reddit.com/r/dataisbeautiful/comments/fqqzki/worst_episode_ever_the_most_commonly_rated_shows/) | Readers wanted to look up their own shows. The author added lookup and hover details. In our archive, the equivalent is finding a morning you remember, inspecting exact readings, and opening that date in the Hall of Fame. |

Useful review cases are a January-to-July temperature comparison, a pinch
anchored on a particular date followed by a horizontal scrub, the 2020 pause,
and an extra Thanksgiving Thursday. Each view should make those checks possible
without guessing a unit or treating a missing morning as zero.
