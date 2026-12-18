#include "opt_bridge.h"

#include <math.h>
#include <stddef.h>

#include "interfaces/highs_c_api.h"

_Static_assert(sizeof(HighsInt) == sizeof(int32_t), "HighsInt must be int32_t");

static void init_outputs(double *out_scalars, int32_t *out_ints) {
  for (int i = 0; i < OPT_OUT_SCALARS_LEN; i++) {
    out_scalars[i] = NAN;
  }
  out_ints[0] = kHighsModelStatusNotset;
  out_ints[1] = kHighsSolutionStatusNone;
  out_ints[2] = -1;
  out_ints[3] = -1;
  out_ints[4] = 0;
}

void opt_highs_free(void *highs) {
  if (highs == NULL) {
    return;
  }
  Highs_destroy(highs);
  // Drop HiGHS's process-global scheduler so in-process solves can vary thread counts.
  Highs_resetGlobalScheduler(1);
}

static int is_error_model_status(HighsInt status) {
  return status == kHighsModelStatusLoadError ||
         status == kHighsModelStatusModelError ||
         status == kHighsModelStatusPresolveError ||
         status == kHighsModelStatusSolveError ||
         status == kHighsModelStatusPostsolveError;
}

typedef struct {
  double dual_bound;
  double gap;
  double node_count;
} MipInfo;

static MipInfo read_mip_info(const void *highs, HighsInt primal_status) {
  MipInfo info = {NAN, NAN, NAN};
  int64_t node_count = -1;
  if (Highs_getInt64InfoValue(highs, "mip_node_count", &node_count) != kHighsStatusOk ||
      node_count < 0) {
    return info;
  }
  info.node_count = (double)node_count;

  double raw_dual_bound = NAN;
  if (Highs_getDoubleInfoValue(highs, "mip_dual_bound", &raw_dual_bound) == kHighsStatusOk &&
      isfinite(raw_dual_bound)) {
    info.dual_bound = raw_dual_bound;
  }

  if (primal_status == kHighsSolutionStatusFeasible) {
    double raw_gap = NAN;
    if (Highs_getDoubleInfoValue(highs, "mip_gap", &raw_gap) == kHighsStatusOk &&
        isfinite(raw_gap) && raw_gap >= 0.0) {
      info.gap = raw_gap;
    }
  }

  return info;
}

void *opt_highs_create(void) {
  void *highs = Highs_create();
  if (highs == NULL) {
    return NULL;
  }
  if (Highs_setBoolOptionValue(highs, "output_flag", 0) != kHighsStatusOk) {
    opt_highs_free(highs);
    return NULL;
  }
  return highs;
}

static int32_t option_status(HighsInt status) {
  if (status != kHighsStatusOk) {
    return OPT_ERR_OPTION;
  }
  return OPT_OK;
}

int32_t opt_highs_set_bool_option(void *highs, const char *name, bool value) {
  if (highs == NULL || name == NULL) {
    return OPT_ERR_INVALID_ARG;
  }
  return option_status(Highs_setBoolOptionValue(highs, name, value ? 1 : 0));
}

int32_t opt_highs_set_int_option(void *highs, const char *name, int32_t value) {
  if (highs == NULL || name == NULL) {
    return OPT_ERR_INVALID_ARG;
  }
  return option_status(Highs_setIntOptionValue(highs, name, value));
}

int32_t opt_highs_set_double_option(void *highs, const char *name, double value) {
  if (highs == NULL || name == NULL) {
    return OPT_ERR_INVALID_ARG;
  }
  return option_status(Highs_setDoubleOptionValue(highs, name, value));
}

static int32_t read_solve_info(
    const void *highs,
    double *out_scalars,
    int32_t *out_ints) {
  const HighsInt model_status = Highs_getModelStatus(highs);

  out_scalars[3] = Highs_getRunTime(highs);
  out_ints[0] = (int32_t)model_status;

  HighsInt sense = 0;
  if (Highs_getObjectiveSense(highs, &sense) == kHighsStatusOk) {
    out_ints[4] = (int32_t)sense;
  }

  // Empty and error model statuses do not populate solution info in HiGHS.
  if (model_status == kHighsModelStatusModelEmpty || is_error_model_status(model_status)) {
    return OPT_OK;
  }

  HighsInt primal_status = kHighsSolutionStatusNone;
  if (Highs_getIntInfoValue(highs, "primal_solution_status", &primal_status) != kHighsStatusOk) {
    return OPT_ERR_INFO;
  }

  const double objective = primal_status == kHighsSolutionStatusFeasible
                               ? Highs_getObjectiveValue(highs)
                               : NAN;

  const MipInfo mip = read_mip_info(highs, primal_status);

  out_scalars[0] = objective;
  out_scalars[1] = mip.dual_bound;
  out_scalars[5] = mip.gap;
  out_scalars[6] = mip.node_count;
  out_ints[1] = (int32_t)primal_status;
  return OPT_OK;
}

static HighsInt pass_csc_model(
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
    const int32_t *integrality) {
  const HighsInt sense = maximize ? kHighsObjSenseMaximize : kHighsObjSenseMinimize;
  if (integrality != NULL) {
    return Highs_passMip(
        highs,
        num_col,
        num_row,
        num_nz,
        kHighsMatrixFormatColwise,
        sense,
        offset,
        col_cost,
        col_lower,
        col_upper,
        row_lower,
        row_upper,
        a_start,
        a_index,
        a_value,
        integrality);
  }
  return Highs_passLp(
      highs,
      num_col,
      num_row,
      num_nz,
      kHighsMatrixFormatColwise,
      sense,
      offset,
      col_cost,
      col_lower,
      col_upper,
      row_lower,
      row_upper,
      a_start,
      a_index,
      a_value);
}

int32_t opt_read_model(void *highs, const char *path) {
  if (highs == NULL || path == NULL || path[0] == '\0') {
    return OPT_ERR_INVALID_ARG;
  }
  if (Highs_readModel(highs, path) == kHighsStatusError) {
    return OPT_ERR_LOAD;
  }
  return OPT_OK;
}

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
    const int32_t *integrality) {
  if (highs == NULL || num_col < 0 || num_row < 0 || num_nz < 0 ||
      !isfinite(offset) || ((num_col == 0 || num_row == 0) && num_nz > 0) ||
      (num_col > 0 &&
       (col_cost == NULL || col_lower == NULL || col_upper == NULL || a_start == NULL)) ||
      (num_row > 0 && (row_lower == NULL || row_upper == NULL)) ||
      (num_nz > 0 && (a_index == NULL || a_value == NULL))) {
    return OPT_ERR_INVALID_ARG;
  }
  const HighsInt pass_status = pass_csc_model(
      highs,
      num_col,
      num_row,
      num_nz,
      maximize,
      offset,
      col_cost,
      col_lower,
      col_upper,
      row_lower,
      row_upper,
      a_start,
      a_index,
      a_value,
      integrality);
  if (pass_status == kHighsStatusError) {
    return OPT_ERR_PASS;
  }
  return OPT_OK;
}

int32_t opt_run(void *highs, double *out_scalars, int32_t *out_ints) {
  if (highs == NULL || out_scalars == NULL || out_ints == NULL) {
    return OPT_ERR_INVALID_ARG;
  }
  init_outputs(out_scalars, out_ints);

  const HighsInt run_status = Highs_run(highs);
  if (run_status == kHighsStatusError && !is_error_model_status(Highs_getModelStatus(highs))) {
    return OPT_ERR_RUN;
  }

  return read_solve_info(highs, out_scalars, out_ints);
}

const char *opt_highs_version(void) { return Highs_version(); }
