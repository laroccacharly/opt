#include "opt_bridge.h"

#include <cmath>
#include <vector>

#include "Highs.h"

// The C API's opaque handle is a Highs*, and only the C++ API lends out the solution
// vector by reference; the C API can only copy it.
static const Highs &as_highs(const void *highs) { return *static_cast<const Highs *>(highs); }
static Highs &as_mutable_highs(void *highs) { return *static_cast<Highs *>(highs); }

int32_t opt_highs_num_col(const void *highs) {
  return static_cast<int32_t>(as_highs(highs).getNumCol());
}

const double *opt_highs_col_value(const void *highs) {
  const HighsSolution &solution = as_highs(highs).getSolution();
  if (!solution.value_valid || solution.col_value.empty()) {
    return nullptr;
  }
  return solution.col_value.data();
}

// Only an LP solve (a relaxation included) leaves valid duals; a MIP solve does not.
const double *opt_highs_col_dual(const void *highs) {
  const HighsSolution &solution = as_highs(highs).getSolution();
  if (!solution.dual_valid || solution.col_dual.empty()) {
    return nullptr;
  }
  return solution.col_dual.data();
}

double opt_highs_solution_objective(const void *highs) {
  const Highs &model = as_highs(highs);
  const HighsSolution &solution = model.getSolution();
  if (!solution.value_valid || static_cast<HighsInt>(solution.col_value.size()) < model.getNumCol()) {
    return NAN;
  }
  return model.getLp().objectiveValue(solution.col_value);
}

// HighsVarType is one byte wide, so the types are copied rather than lent.
int32_t get_integrality(const void *highs, int32_t *out_integrality) {
  if (highs == nullptr || out_integrality == nullptr) {
    return OPT_ERR_INVALID_ARG;
  }
  const HighsLp &lp = as_highs(highs).getLp();
  for (HighsInt col = 0; col < lp.num_col_; col++) {
    out_integrality[col] =
        lp.integrality_.empty() ? 0 : static_cast<int32_t>(lp.integrality_[col]);
  }
  return OPT_OK;
}

int32_t fix_cols_to_zero(void *highs, int32_t count, const int32_t *cols) {
  if (highs == nullptr || count < 0 || (count > 0 && cols == nullptr)) {
    return OPT_ERR_INVALID_ARG;
  }
  if (count == 0) {
    return OPT_OK;
  }
  const std::vector<double> zeros(static_cast<size_t>(count), 0.0);
  const HighsStatus status =
      as_mutable_highs(highs).changeColsBounds(count, cols, zeros.data(), zeros.data());
  if (status == HighsStatus::kError) {
    return OPT_ERR_FIX;
  }
  return OPT_OK;
}

// The C API would also take row values; HiGHS computes them from the columns.
int32_t set_start_solution(void *highs, const double *col_value) {
  if (highs == nullptr || col_value == nullptr) {
    return OPT_ERR_INVALID_ARG;
  }
  Highs &model = as_mutable_highs(highs);
  HighsSolution start;
  start.col_value.assign(col_value, col_value + model.getNumCol());
  start.value_valid = true;
  if (model.setSolution(start) == HighsStatus::kError) {
    return OPT_ERR_START;
  }
  return OPT_OK;
}
