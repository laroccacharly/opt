* minimize -3x - 2y
* s.t.      x +  y <= 4
*           x + 3y <= 6
*           x      <= 3
*           x, y   >= 0
* Optimal solution: x = 3, y = 1, objective = -11
NAME          TOY
ROWS
 N  OBJ
 L  R1
 L  R2
 L  R3
COLUMNS
    X         OBJ       -3.0
    X         R1         1.0
    X         R2         1.0
    X         R3         1.0
    Y         OBJ       -2.0
    Y         R1         1.0
    Y         R2         3.0
RHS
    RHS1      R1         4.0
    RHS1      R2         6.0
    RHS1      R3         3.0
ENDATA
