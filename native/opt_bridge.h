#pragma once

#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

enum {
  OPT_OK = 0,
  OPT_ERR_INVALID_ARG = 1,
  OPT_ERR_OPTION = 2,
  OPT_ERR_LOAD = 3,
  OPT_ERR_PASS = 4,
  OPT_ERR_RUN = 5,
  OPT_ERR_INFO = 6,
  OPT_ERR_FIX = 7,
  OPT_ERR_START = 8,
};

enum {
  OPT_OUT_SCALARS_LEN = 7,
  OPT_OUT_INTS_LEN = 5,
};

// Shared output layout:
// out_scalars (len 7):
//   [0] objective       (NAN if no feasible primal solution)
//   [1] dual_bound      (NAN if unavailable or non-finite)
//   [2] lp_lower_bound  (NAN if not applicable)
//   [3] runtime         (seconds, HiGHS's own clock)
//   [4] lp_time         (NAN if not applicable)
//   [5] mip_gap         (NAN if unavailable, non-finite, or no feasible primal solution)
//   [6] mip_node_count  (NAN if not a MIP solve)
//
// out_ints (len 5):
//   [0] model_status    (kHighsModelStatus*)
//   [1] primal_status   (kHighsSolutionStatus*)
//   [2] num_zero        (-1 if not applicable)
//   [3] num_fixed       (-1 if not applicable)
//   [4] objective_sense (kHighsObjSense*: 1 minimize, -1 maximize; 0 if unavailable)
//
// A solve is a sequence of calls on one HiGHS instance: create it, set options, read or
// pass the model, set the options that must not bound the load, then run. C never frees
// the instance; the caller always releases it with opt_highs_free (a no-op on NULL).
// Each call is synchronous, so the caller times the load around it.

// A new HiGHS instance with logging off, or NULL when HiGHS cannot be created.
void *opt_highs_create(void);

// Set one HiGHS option by name. OPT_ERR_OPTION when HiGHS rejects the name or value.
int32_t opt_highs_set_bool_option(void *highs, const char *name, bool value);
int32_t opt_highs_set_int_option(void *highs, const char *name, int32_t value);
int32_t opt_highs_set_double_option(void *highs, const char *name, double value);

// Reads a model file (MPS, plain or gzipped). OPT_ERR_LOAD when HiGHS cannot read it.
int32_t opt_read_model(void *highs, const char *path);

// Passes a column-wise (CSC) LP or MIP from caller-owned arrays. integrality may be NULL
// for a pure LP; otherwise it has length num_col with HiGHS var type values
// (0 = continuous, 1 = integer, 2 = semi-continuous, 3 = semi-integer, 4 = implicit integer).
// OPT_ERR_PASS when HiGHS rejects it.
int32_t opt_pass_csc(
    void *highs,
    int32_t num_col,
    int32_t num_row,
    int32_t num_nz,
    bool maximize,
    double offset,
    const double *col_cost,
    const double *col_lower,
    const double *col_upper,
    const double *row_lower,
    const double *row_upper,
    const int32_t *a_start,
    const int32_t *a_index,
    const double *a_value,
    const int32_t *integrality);

// Runs HiGHS on the loaded model and fills the shared output layout.
int32_t opt_run(void *highs, double *out_scalars, int32_t *out_ints);

// Number of columns of the model held by highs.
int32_t opt_highs_num_col(const void *highs);

// Borrows HiGHS's own primal column values (length opt_highs_num_col), without copying.
// NULL when HiGHS holds no primal values. Valid until opt_highs_free.
const double *opt_highs_col_value(const void *highs);

// Borrows HiGHS's own column duals, the reduced costs (length opt_highs_num_col), without
// copying. NULL when HiGHS holds no dual values, as after a MIP solve. Valid until opt_highs_free.
const double *opt_highs_col_dual(const void *highs);

// Evaluates c·x + offset on the loaded model from HiGHS's primal vector, independent of
// HiGHS's reported objective value. NAN when HiGHS holds no primal vector.
double opt_highs_solution_objective(const void *highs);

// Copies the variable type of each column (HiGHS var type values, see opt_pass_csc) into
// out_integrality, of length opt_highs_num_col. A pure LP copies all zeros (continuous).
int32_t get_integrality(const void *highs, int32_t *out_integrality);

// Fixes the given columns to zero (both bounds). cols holds count distinct indices in
// ascending order. OPT_ERR_FIX when HiGHS rejects the change.
int32_t fix_cols_to_zero(void *highs, int32_t count, const int32_t *cols);

// Hands HiGHS a starting solution for the next run: col_value has one value per column of the
// loaded model. A MIP solve keeps it as its first incumbent when it is feasible. OPT_ERR_START
// when HiGHS rejects it.
int32_t set_start_solution(void *highs, const double *col_value);

void opt_highs_free(void *highs);

const char *opt_highs_version(void);

#ifdef __cplusplus
}
#endif
