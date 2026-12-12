# Timeline editing

The Timeline page appears under 「页面」 when the project contains a Timeline data file.
Edit or add an entry there, then save with Ctrl+S. The editor reads category keys and labels
from the site's Timeline configuration.

| Project layout | Entries | Configuration |
| --- | --- | --- |
| Package | `shirones/config/data/timeline.ts` | `shirones/config/timelineConfig.ts` |
| Theme source | `src/data/timeline.ts` | `src/config/timelineConfig.ts` |

The data file exports a literal `timelineData` array. The form covers the title, date,
category, subtitle, location, description, and featured flag. Dates can be a year, month,
day, or range such as `2024.09 – 至今`.

Use **配置 → 页面配置 → 时间线** to set the website's date order. Choose **最新在前**
for newest first or **最早在前** for oldest first. The default is newest first.

Studio parses the TypeScript source without importing or executing the site's module.
It patches the edited properties or array entries and uses the original file hash when
saving. Other source text and unedited fields stay in the file.

Site configurations that provide a separate `items` list need to be edited at that data
source. Programmatically generated lists and computed values in editable fields are
reported when opening the page.
