
## Follow-up: the most repeated raw coordinates

Read-only investigation, run by `validation/hotspots.py`. The 15 exact (lat, lon) pairs with most collisions over 2014–2025 (18,526 distinct pairs hold 661,597 mapped collisions; the top 15 hold 26,243, 4.0%). What is at each point comes from OpenStreetMap: Nominatim reverse geocoding (zoom 18) and an Overpass search for police stations, malls, car parks, supermarkets, schools, stations and motorway ramps within 150 m. City-wide mix of the 661,597 mapped collisions for comparison: fatal 0.10%, injury 14.2%, fail to remain 17.2%, property damage 68.5%; hour bands 0–5 h 5.7%, 6–9 h 16.1%, 10–15 h 39.6%, 16–19 h 28.0%, 20–23 h 10.6%.

| # | Raw point | Collisions 2014–25 | Per year | Nearest intersection (distance) | PD / FTR / injury % / fatal n | Hour bands 0–5 h / 6–9 h / 10–15 h / 16–19 h / 20–23 h | Hour-profile distance | Reading |
|---|---|---|---|---|---|---|---|---|
| 1 | 43.739961, -79.329640 | 2,779 | 232 | Lawrence Ave E / Old Lawrence Ave (1 m) | 77% / 6% / 16% / 1 | 4% / 17% / 39% / 27% / 13% | 0.07 | consistent with a busy junction |
| 2 | 43.723657, -79.451306 | 2,330 | 194 | Highland Hill / Alcester Crt (1 m) | 50% / 47% / 3% / 0 | 5% / 8% / 46% / 31% / 10% | 0.13 | car-park pattern (collisions in a mall car park, placed at the adjacent intersection) |
| 3 | 43.776636, -79.254241 | 2,017 | 168 | Progress Ave / McCowan Rd S Progress Ave Ramp (3 m) | 49% / 47% / 4% / 0 | 1% / 5% / 49% / 36% / 8% | 0.19 | car-park pattern (collisions in a mall car park, placed at the adjacent intersection) |
| 4 | 43.697606, -79.336364 | 1,996 | 166 | Airley Cres / Four Oaks Gt (1 m) | 77% / 8% / 15% / 2 | 8% / 18% / 31% / 29% / 14% | 0.12 | consistent with a busy junction |
| 5 | 43.765821, -79.281097 | 1,719 | 143 | Ellesmere Rd / Kennedy Rd (1 m) | 72% / 12% / 16% / 1 | 2% / 11% / 48% / 30% / 8% | 0.13 | consistent with a busy junction |
| 6 | 43.775882, -79.343746 | 1,703 | 142 | Sheppard Ave E / Parkway Forest Dr (6 m) | 57% / 38% / 5% / 0 | 2% / 7% / 48% / 35% / 8% | 0.16 | car-park pattern (collisions in a mall car park, placed at the adjacent intersection) |
| 7 | 43.757767, -79.337953 | 1,699 | 142 | York Mills Rd / Laurentide Dr (3 m) | 74% / 7% / 19% / 0 | 5% / 20% / 36% / 28% / 12% | 0.10 | consistent with a busy junction |
| 8 | 43.768847, -79.466916 | 1,646 | 137 | Dufferin St / Finch Ave W (1 m) | 76% / 9% / 16% / 0 | 5% / 14% / 44% / 29% / 8% | 0.08 | consistent with a busy junction |
| 9 | 43.632513, -79.434300 | 1,599 | 133 | Jameson Ave / Jameson Lakeshore E Ramp / Gardine (5 m) | 79% / 8% / 13% / 1 | 7% / 21% / 33% / 26% / 13% | 0.10 | consistent with a busy junction |
| 10 | 43.633383, -79.434565 | 1,570 | 131 | Lake Shore Blvd W / Jameson Ave / Jameson Av Gar (1 m) | 76% / 10% / 13% / 3 | 8% / 21% / 33% / 23% / 16% | 0.14 | consistent with a busy junction |
| 11 | 43.776431, -79.231745 | 1,514 | 126 | Ellesmere Rd / Markham Rd (1 m) | 72% / 12% / 16% / 0 | 3% / 14% / 42% / 31% / 10% | 0.09 | consistent with a busy junction |
| 12 | 43.638544, -79.392133 | 1,452 | 121 | Spadina Ave / Lake Shore Blvd W / Lower Spadina  (8 m) | 77% / 11% / 13% / 0 | 9% / 16% / 33% / 26% / 17% | 0.13 | consistent with a busy junction |
| 13 | 43.720781, -79.332582 | 1,423 | 119 | Seton Park Rd / Ferrand Dr (1 m) | 78% / 9% / 13% / 0 | 5% / 18% / 35% / 30% / 12% | 0.11 | consistent with a busy junction |
| 14 | 43.757230, -79.517721 | 1,419 | 118 | Jane St / Finch Ave W (4 m) | 69% / 19% / 12% / 0 | 7% / 15% / 40% / 28% / 10% | 0.06 | consistent with a busy junction |
| 15 | 43.783289, -79.288264 | 1,377 | 115 | Kennedy Rd / Sheppard Ave E (0 m) | 71% / 13% / 16% / 2 | 2% / 14% / 40% / 33% / 11% | 0.08 | consistent with a busy junction |

*Hour-profile distance* is the total-variation distance between the point's 24-hour profile and the city's (0 = same, 1 = no overlap). Typical busy junctions land at 0.05–0.10.

**Reading.** 3 of the 15 points have the numbers of a shopping-centre car park: fail-to-remain 38–47% against 17% city-wide, injury + fatal 3–5% against 14%, a mall mapped within 150 m, and collisions concentrated in shopping hours (at Scarborough Town Centre 85% fall between 10:00 and 19:59). That pattern fits real minor collisions in a car park that TPS locates at the street intersection next to it, not an invented location: they are spread over all twelve years with no step, and the hours follow opening times. The other twelve look like ordinary busy junctions: 69–79% property damage, 12–19% injury, normal fail-to-remain shares, and rush-hour profiles. **No police station (and so no collision reporting centre mapped as one) lies within 150 m of any of the 15 points**, and none shows the signature of a reporting location (such a point would hold mostly fail-to-remain reports, at office hours, with no injuries). The app already flags such intersections as parking-lot-like (`lot_rule`); this check supports that flag for the three malls and shows it does not need to be applied to the others. Those three stay in the rankings as the app documents.

Worth a look: point 10 (Lake Shore Blvd W / Jameson Ave) holds 34–147 collisions a year in 2014–2023 (lowest in 2020–2022) but 277 in 2024 and 256 in 2025, while point 9, about 100 m away on the Jameson ramp, fell from 225 (2015) to 59 (2025). Either a real change or TPS locating the same area's collisions differently from 2024; the data cannot tell which.

### What OpenStreetMap shows at each point

**1. 43.739961, -79.329640** (2,779 collisions; per year 14:228, 15:461, 16:350, 17:292, 18:219, 19:199, 20:98, 21:119, 22:206, 23:195, 24:235, 25:177)
- OSM address: Lawrence Avenue East, Victoria Village, Parkwoods-O'Connor Hills, Don Valley East, North York, Toronto, Ontario, Canada
- Within 150 m: highway=motorway_link: unnamed; parking (surface): unnamed
- Evidence: a car park is mapped within 150 m (most junctions have one) → **consistent with a busy junction**

**2. 43.723657, -79.451306** (2,330 collisions; per year 14:276, 15:199, 16:185, 17:207, 18:215, 19:200, 20:80, 21:100, 22:199, 23:244, 24:213, 25:212)
- OSM address: Highland Hill, Yorkdale-Glen Park, Eglinton—Lawrence, North York, Toronto, Ontario, Canada
- Within 150 m: parking (surface): unnamed; shop=mall: Yorkdale Shopping Centre
- Evidence: fail-to-remain share 47% (city 17%); fatal+injury only 3% (city 14%); mall within 150 m; hour profile differs from the city's (distance 0.13) → **car-park pattern (collisions in a mall car park, placed at the adjacent intersection)**

**3. 43.776636, -79.254241** (2,017 collisions; per year 14:155, 15:174, 16:162, 17:192, 18:230, 19:225, 20:79, 21:95, 22:157, 23:156, 24:197, 25:195)
- OSM address: Progress Avenue, Bendale-Glen Andrew, Scarborough Centre, Scarborough, Toronto, Ontario, Canada
- Within 150 m: parking (surface): P1, P2; shop=mall: Scarborough Town Centre
- Evidence: fail-to-remain share 47% (city 17%); fatal+injury only 4% (city 14%); mall within 150 m; hour profile differs from the city's (distance 0.19) → **car-park pattern (collisions in a mall car park, placed at the adjacent intersection)**

**4. 43.697606, -79.336364** (1,996 collisions; per year 14:157, 15:261, 16:235, 17:211, 18:122, 19:151, 20:78, 21:74, 22:161, 23:180, 24:181, 25:185)
- OSM address: Airley Crescent, Old East York, Toronto—Danforth, Toronto, Ontario, Canada
- Within 150 m: nothing of the listed kinds within 150 m
- Evidence: none of the indicators → **consistent with a busy junction**

**5. 43.765821, -79.281097** (1,719 collisions; per year 14:116, 15:143, 16:127, 17:137, 18:151, 19:165, 20:101, 21:84, 22:128, 23:174, 24:203, 25:190)
- OSM address: Ellesmere Road, Dorset Park, Scarborough Centre, Scarborough, Toronto, Ontario, Canada
- Within 150 m: parking (surface): unnamed
- Evidence: a car park is mapped within 150 m (most junctions have one); hour profile differs from the city's (distance 0.13) → **consistent with a busy junction**

**6. 43.775882, -79.343746** (1,703 collisions; per year 14:160, 15:160, 16:177, 17:162, 18:167, 19:156, 20:56, 21:59, 22:107, 23:171, 24:156, 25:172)
- OSM address: Sheppard Avenue East, Don Valley Village, Don Valley North, North York, Toronto, Ontario, Canada
- Within 150 m: parking (multi-storey): Fairview Mall Parking; parking (surface): Fairview Mall Parking; shop=mall: CF Fairview Mall
- Evidence: fail-to-remain share 38% (city 17%); fatal+injury only 5% (city 14%); mall within 150 m; hour profile differs from the city's (distance 0.16) → **car-park pattern (collisions in a mall car park, placed at the adjacent intersection)**

**7. 43.757767, -79.337953** (1,699 collisions; per year 14:151, 15:246, 16:164, 17:194, 18:141, 19:121, 20:58, 21:89, 22:119, 23:130, 24:139, 25:147)
- OSM address: York Mills Road, Parkway West, Parkwoods-O'Connor Hills, Don Valley East, North York, Toronto, Ontario, Canada
- Within 150 m: highway=motorway_link: unnamed
- Evidence: none of the indicators → **consistent with a busy junction**

**8. 43.768847, -79.466916** (1,646 collisions; per year 14:150, 15:169, 16:202, 17:170, 18:127, 19:135, 20:82, 21:67, 22:111, 23:140, 24:159, 25:134)
- OSM address: Finch Avenue West, Bathurst Manor, York Centre, North York, Toronto, Ontario, Canada
- Within 150 m: parking (surface): unnamed
- Evidence: a car park is mapped within 150 m (most junctions have one) → **consistent with a busy junction**

**9. 43.632513, -79.434300** (1,599 collisions; per year 14:114, 15:225, 16:205, 17:215, 18:174, 19:135, 20:90, 21:76, 22:120, 23:91, 24:95, 25:59)
- OSM address: Jameson Avenue, South Parkdale, Parkdale—High Park, Toronto, Ontario, Canada
- Within 150 m: highway=motorway: Gardiner Expressway; highway=motorway_link: unnamed
- Evidence: none of the indicators → **consistent with a busy junction**

**10. 43.633383, -79.434565** (1,570 collisions; per year 14:93, 15:127, 16:124, 17:108, 18:116, 19:139, 20:34, 21:61, 22:88, 23:147, 24:277, 25:256)
- OSM address: Lake Shore Boulevard West, South Parkdale, Parkdale—High Park, Toronto, Ontario, Canada
- Within 150 m: amenity=hospital: E.W. Bickle Centre for Complex Continuing Care; highway=motorway: Gardiner Expressway; highway=motorway_link: unnamed; parking (surface): unnamed; parking (underground): unnamed
- Evidence: a car park is mapped within 150 m (most junctions have one); hour profile differs from the city's (distance 0.14) → **consistent with a busy junction**

**11. 43.776431, -79.231745** (1,514 collisions; per year 14:106, 15:97, 16:138, 17:160, 18:191, 19:149, 20:83, 21:77, 22:117, 23:132, 24:127, 25:137)
- OSM address: Ellesmere Road, Golfdale-Cedarbrae-Woburn, Scarborough—Guildwood, Scarborough, Toronto, Ontario, Canada
- Within 150 m: parking (multi-storey): unnamed; parking (surface): unnamed; shop=supermarket: Panchvati Supermarket
- Evidence: a car park is mapped within 150 m (most junctions have one) → **consistent with a busy junction**

**12. 43.638544, -79.392133** (1,452 collisions; per year 14:58, 15:141, 16:132, 17:163, 18:137, 19:111, 20:69, 21:67, 22:102, 23:142, 24:198, 25:132)
- OSM address: Spadina Avenue, Harbourfront-CityPlace, Downtown, Spadina—Fort York, Toronto, Ontario, Canada
- Within 150 m: highway=motorway: Gardiner Expressway; highway=motorway_link: unnamed; parking (multi-storey): unnamed; parking (surface): unnamed
- Evidence: a car park is mapped within 150 m (most junctions have one); hour profile differs from the city's (distance 0.13) → **consistent with a busy junction**

**13. 43.720781, -79.332582** (1,423 collisions; per year 14:108, 15:214, 16:192, 17:151, 18:110, 19:130, 20:49, 21:55, 22:76, 23:112, 24:107, 25:119)
- OSM address: Ferrand Drive, Flemingdon Park, Don Valley East, North York, Toronto, Ontario, Canada
- Within 150 m: highway=motorway_link: unnamed; parking (multi-storey): unnamed; parking (surface): unnamed
- Evidence: a car park is mapped within 150 m (most junctions have one) → **consistent with a busy junction**

**14. 43.757230, -79.517721** (1,419 collisions; per year 14:144, 15:182, 16:165, 17:163, 18:184, 19:144, 20:76, 21:58, 22:65, 23:82, 24:78, 25:78)
- OSM address: Jane and Finch, Jane Street, Black Creek, Humber River—Black Creek, North York, Toronto, Ontario, Canada
- Within 150 m: parking (surface): Jane-Finch Mall Parking Lot; railway=station: Jane and Finch; shop=mall: Yorkgate Mall
- Evidence: mall within 150 m → **consistent with a busy junction**

**15. 43.783289, -79.288264** (1,377 collisions; per year 14:119, 15:149, 16:139, 17:142, 18:135, 19:126, 20:82, 21:74, 22:92, 23:97, 24:92, 25:130)
- OSM address: Sheppard Avenue East, Agincourt South-Malvern West, Scarborough—Agincourt, Scarborough, Toronto, Ontario, Canada
- Within 150 m: parking (multi-storey): unnamed; parking (surface): unnamed; parking (underground): unnamed
- Evidence: a car park is mapped within 150 m (most junctions have one) → **consistent with a busy junction**


### The point 274 m from the Highway 400 ramp node

Raw point **43.762510, -79.532380** (Highway 400 / Finch 400 N Ramp, 274 m away): **34 collisions** in 2014–2025 (per year: 2014: 2, 2015: 1, 2016: 6, 2017: 1, 2018: 2, 2019: 2, 2020: 1, 2021: 2, 2022: 4, 2023: 4, 2024: 5, 2025: 4).
- Severity: fatal 0, injury 4, fail to remain 10, property damage 20 (shares 59% PD / 29% FTR / 12% injury). Hour profile distance to the city: 0.35.
- OSM: Highway 400, Black Creek, Humber River—Black Creek, North York, Toronto, Ontario, Canada. Within 150 m: highway=motorway: Highway 400.
- Other raw points within 25 m of it: 0 collisions.

Hexagon layer (the app's pointy-top grid, rebuilt from the app's city files exactly as the app places collisions: assigned ones at their intersection, unassigned ones at their own coordinates). The cell containing this point:

| Period | Hex radius | Collisions in the cell | …of which at this point | Rank among non-empty cells | p99 cell | Busiest cell |
|---|---|---|---|---|---|---|
| 2025 | 500 m | 13 | 4 | 750 of 966 | 337 | 475 |
| 2025 | 354 m | 4 | 4 | 1464 of 1,776 | 203 | 340 |
| 2025 | 250 m | 4 | 4 | 2047 of 3,076 | 133 | 273 |
| 2025 | 177 m | 4 | 4 | 2446 of 4,693 | 95 | 332 |
| 2025 | 125 m | 4 | 4 | 2688 of 6,400 | 76 | 273 |
| 2025 | 88 m | 4 | 4 | 2785 of 7,884 | 67 | 315 |
| 2014–2025 | 500 m | 105 | 34 | 813 of 984 | 3676 | 6,361 |
| 2014–2025 | 354 m | 35 | 34 | 1614 of 1,853 | 2339 | 3,728 |
| 2014–2025 | 250 m | 34 | 34 | 2363 of 3,394 | 1544 | 2,779 |
| 2014–2025 | 177 m | 34 | 34 | 2898 of 5,825 | 1048 | 3,353 |
| 2014–2025 | 125 m | 34 | 34 | 3263 of 9,133 | 797 | 2,779 |
| 2014–2025 | 88 m | 34 | 34 | 3460 of 12,637 | 644 | 3,169 |


### What the TPS documentation says about coordinates

Read from the TPS ArcGIS feature service (https://services.arcgis.com/S9th0jAJ7bqgIRjw/arcgis/rest/services/Traffic_Collisions_Open_Data/FeatureServer/0, layer description and field aliases, fetched when this was run). The TPS data-portal pages and downloadable documentation (tps.ca, open data portal) answered HTTP 403 to automated fetches here and could not be read.

Layer description, verbatim:

> This dataset includes all Motor Vehicle Collision (MVC) occurrences by their occurrence date and related offences. The MVC categories include property damage (PD) collisions, Fail to Remain (FTR) collisions, injury collisions and fatalities. This data is provided at the occurrence level, therefore multiple offences and/or victims can be associated with each record. Traffic Collisions DashboardDownload DocumentationIn this dataset, a collision is defined as the contact resulting from the motion of a motor vehicle or streetcar or its load, which produces property damage, injury or death. The term collision indicates that the initial point of contact involved at least one motor vehicle or streetcar.Definitions:Fatal Collisions occur when an individual’s injuries from a MVC result in a fatality within 30 days. Please note this category excludes:(i)   Occurrences on private property(ii)  Occurrences related to sudden death prior to collision (suicide or medical episode)(iii) Occurrences where the individual has died more than 30 days after the collisionPersonal Injury Collisions occur when an individual involved in a MVC suffers personal injuries. Fail to Remain Collisions occur when an individual involved in a MVC fails to stop and provide their information at the scene of a collision.Property Damage Collisions occur when an individual’s property has been damaged in a MVC or the value of damages is less than $2,000 for all involved parties.This data does not include occurrences that have been deemed unfounded. The definition of unfounded according to Statistics Canada is: “It has been determined through police investigation that the offence reported did not occur, nor was it attempted” (Statistics Canada, 2020).**** Statistics Canada. 2020. Uniform Crime Reporting Manual. Surveys and Statistical Programs. Canadian Centre for Justice Statistics.

The layer's field list gives the location fields (`LAT_WGS84`, `LONG_WGS84`, `HOOD_158`, `NEIGHBOURHOOD_158`, `DIVISION`) no description at all, only their names.

Location-related words in the description (the only text I could read): private property. **The readable documentation says nothing about default, placeholder, offset or approximate coordinates, nor about (0, 0) or how a location is assigned.** The one related statement is that *fatal* collisions exclude occurrences on private property, which says nothing about non-fatal ones. It does not say how a location is chosen, so whether TPS assigns private-property or reporting-centre collisions to a nominal point is unknown from this source; the evidence above is the only guide.

