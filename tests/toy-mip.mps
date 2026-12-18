* minimize -3x - 2y
* s.t.     2x + 2y <= 5
*          0 <= x, y <= 2
*          x, y integer
* MIP optimum:           x = 2, y = 0,   objective = -6, dualBound = -6
* LP relaxation optimum: x = 2, y = 0.5, objective = -7, dualBound = null
NAME          TOYMIP
ROWS
 N  OBJ
 L  R1
COLUMNS
    MARK0000  'MARKER'                 'INTORG'
    X         OBJ       -3.0
    X         R1         2.0
    Y         OBJ       -2.0
    Y         R1         2.0
    MARK0001  'MARKER'                 'INTEND'
RHS
    RHS1      R1         5.0
BOUNDS
 UP BND1      X          2.0
 UP BND1      Y          2.0
ENDATA
