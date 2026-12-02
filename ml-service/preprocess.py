from typing import Tuple, Dict, Any, cast
import pandas as pd
from sklearn.pipeline import Pipeline
from sklearn.impute import SimpleImputer
from sklearn.preprocessing import StandardScaler
from sklearn.model_selection import GroupShuffleSplit

from config import (
    CSV_DATASET_PATH,
    FEATURE_COLUMNS,
    IDENTIFIER_COLUMNS,
    LEAKAGE_AND_TARGET_COLUMNS,
    RANDOM_SEED,
    TEST_SIZE,
)


def create_preprocessing_pipeline() -> Pipeline:
    """
    Creates a reproducible preprocessing pipeline for tree-based models.
    Imputes missing/NaN values using median strategy fitted strictly on training data.
    """
    return Pipeline([
        ("imputer", SimpleImputer(strategy="median"))
    ])


def create_lr_preprocessing_pipeline() -> Pipeline:
    """
    Creates a reproducible preprocessing pipeline for Logistic Regression.
    Applies median imputation followed by StandardScaler, fitted strictly on training data.
    """
    return Pipeline([
        ("imputer", SimpleImputer(strategy="median")),
        ("scaler", StandardScaler()),
    ])


def load_and_validate_dataset(csv_path=CSV_DATASET_PATH) -> pd.DataFrame:
    """
    Loads dataset from CSV, validates schema, and removes duplicate student+snapshot rows.
    """
    if not csv_path.exists():
        raise FileNotFoundError(f"Dataset file not found at: {csv_path}")

    df = pd.read_csv(csv_path)

    missing_cols = [c for c in FEATURE_COLUMNS if c not in df.columns]
    if missing_cols:
        raise ValueError(f"Dataset missing required feature columns: {missing_cols}")

    initial_len = len(df)
    df = df.drop_duplicates(subset=["student_id_anon", "snapshot_id"]).copy()
    if len(df) < initial_len:
        print(f"[Preprocessing] Removed {initial_len - len(df)} duplicate snapshots")

    return df


def verify_no_leakage(X: pd.DataFrame) -> None:
    """
    Asserts that zero identifier, metadata, or future target/leakage columns are present in X.
    """
    forbidden = set(IDENTIFIER_COLUMNS + LEAKAGE_AND_TARGET_COLUMNS)
    overlap = forbidden.intersection(set(X.columns))
    assert len(overlap) == 0, f"DATA LEAKAGE DETECTED! Forbidden columns in features: {overlap}"
    assert list(X.columns) == FEATURE_COLUMNS, "Feature column ordering mismatch"


def get_grouped_split_details(
    df: pd.DataFrame,
    target_column: str,
    test_size: float = TEST_SIZE,
    random_state: int = RANDOM_SEED
) -> Dict[str, Any]:
    """
    Splits eligible records into Train and Test subsets using student_id_anon grouping.
    Excludes rows where target_column is NaN/Null without fabricating or filling labels.
    Guarantees zero student-group overlap between Train and Test.
    """
    valid_mask = df[target_column].notna()
    filtered_df = cast(pd.DataFrame, df.loc[valid_mask].copy())

    X = cast(pd.DataFrame, filtered_df.loc[:, FEATURE_COLUMNS].copy())
    verify_no_leakage(X)

    y = cast(pd.Series, filtered_df[target_column]).astype(int).copy()
    groups = cast(pd.Series, filtered_df["student_id_anon"]).copy()

    gss = GroupShuffleSplit(n_splits=1, test_size=test_size, random_state=random_state)
    train_idx, test_idx = next(gss.split(X, y, groups=groups))

    X_train = cast(pd.DataFrame, X.iloc[train_idx].copy())
    X_test = cast(pd.DataFrame, X.iloc[test_idx].copy())
    y_train = cast(pd.Series, y.iloc[train_idx].copy())
    y_test = cast(pd.Series, y.iloc[test_idx].copy())
    groups_train = cast(pd.Series, groups.iloc[train_idx].copy())
    groups_test = cast(pd.Series, groups.iloc[test_idx].copy())

    train_students = set(groups_train)
    test_students = set(groups_test)
    student_overlap = train_students.intersection(test_students)
    assert len(student_overlap) == 0, f"DATA LEAKAGE DETECTED! Overlapping students: {student_overlap}"

    meta_cols = ["student_id_anon", "snapshot_id", "institution_code", "department_code", "cutoff_date"]
    meta_train = cast(pd.DataFrame, filtered_df.iloc[train_idx][meta_cols].copy())
    meta_test = cast(pd.DataFrame, filtered_df.iloc[test_idx][meta_cols].copy())

    return {
        "X_train": X_train,
        "X_test": X_test,
        "y_train": y_train,
        "y_test": y_test,
        "groups_train": groups_train,
        "groups_test": groups_test,
        "meta_train": meta_train,
        "meta_test": meta_test,
        "train_students_count": len(train_students),
        "test_students_count": len(test_students),
        "eligible_count": len(filtered_df),
        "excluded_missing_target_count": int(len(df) - len(filtered_df)),
    }


def get_grouped_train_test_split(
    df: pd.DataFrame,
    target_column: str,
    test_size: float = TEST_SIZE,
    random_state: int = RANDOM_SEED
) -> Tuple[pd.DataFrame, pd.DataFrame, pd.Series, pd.Series]:
    """
    Backward-compatible wrapper returning (X_train, X_test, y_train, y_test).
    """
    details = get_grouped_split_details(df, target_column, test_size=test_size, random_state=random_state)

    print(f"[Split] Target: {target_column}")
    print(f"        Train samples: {len(details['X_train'])} ({details['train_students_count']} distinct students)")
    print(f"        Test samples:  {len(details['X_test'])} ({details['test_students_count']} distinct students)")
    print(f"        Train Class Balance: Positive={int((details['y_train'] == 1).sum())}, Negative={int((details['y_train'] == 0).sum())}")
    print(f"        Test Class Balance:  Positive={int((details['y_test'] == 1).sum())}, Negative={int((details['y_test'] == 0).sum())}")

    return details["X_train"], details["X_test"], details["y_train"], details["y_test"]


def get_temporal_split(
    df: pd.DataFrame,
    target_column: str,
    train_snapshots=("SNAP_1", "SNAP_2"),
    test_snapshots=("SNAP_3",),
) -> Dict[str, Any]:
    """
    Temporal validation split: trains on earlier snapshot cutoffs and evaluates on later cutoff.
    Note: Same students appear across temporal waves, so this tests intra-cohort temporal
    generalization rather than unseen-student generalization.
    """
    valid_df = cast(pd.DataFrame, df.loc[df[target_column].notna()].copy())
    train_df = cast(pd.DataFrame, valid_df.loc[cast(pd.Series, valid_df["snapshot_id"]).isin(train_snapshots)].copy())
    test_df = cast(pd.DataFrame, valid_df.loc[cast(pd.Series, valid_df["snapshot_id"]).isin(test_snapshots)].copy())

    return {
        "X_train": train_df[FEATURE_COLUMNS].copy(),
        "y_train": train_df[target_column].astype(int).copy(),
        "X_test": test_df[FEATURE_COLUMNS].copy(),
        "y_test": test_df[target_column].astype(int).copy(),
        "train_snapshots": list(train_snapshots),
        "test_snapshots": list(test_snapshots),
        "train_samples": len(train_df),
        "test_samples": len(test_df),
    }
