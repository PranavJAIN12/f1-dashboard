# Telemetry channels

Speed is in km/h. Throttle is the pedal position from 0 to 100 percent. Brake is on/off in OpenF1 data (or pressure in some sources). RPM is engine speed. Gear is 1 to 8. DRS values indicate whether the flap is closed, eligible or open. Car data is sampled around 3.7 Hz, location data about 3.7 Hz as x, y, z coordinates in decimetres, which is used to draw the track map.

# Reading a telemetry trace

Compare two laps by distance. A later braking point (brake trace starts further along) with higher minimum corner speed and earlier full throttle means a quicker corner. Top speed on straights reflects power unit and drag level: low-downforce setups are faster on straights and slower in corners. Mini-sectors coloured by the faster driver show where time is gained.

# Sectors and laps

Each circuit is split into three timing sectors. A purple sector or lap is the overall fastest, green is a personal best, yellow is slower than personal best. Lap time is the sum of the three sectors and is given in seconds in this dashboard.

# Glossary

Pole position: first on the grid. Grid: starting order. Out-lap: lap leaving the pits. In-lap: lap entering the pits. Dirty air: turbulent air behind another car that reduces downforce. Parc fermé: conditions under which cars cannot be altered after qualifying. Box: radio call to pit. Stint: laps on one set of tyres. Lapped: a car passed by the leader. DNF: did not finish. DNS: did not start. DSQ: disqualified. Retirement: stopped during the race. Podium: top three. Hat-trick: pole, fastest lap and win in one race. Grand Chelem: pole, win, fastest lap and leading every lap.

# Drivers and teams

Drivers are identified by three-letter codes such as VER (Verstappen), HAM (Hamilton), LEC (Leclerc), NOR (Norris), PIA (Piastri), RUS (Russell), SAI (Sainz) and ALO (Alonso). Each team (constructor) fields two drivers. Team names change by sponsor; the dashboard uses the name in the OpenF1 data.
