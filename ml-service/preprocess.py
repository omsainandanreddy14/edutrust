import json
import numpy as np
import pandas as pd
from typing import Tuple, Dict, Any
from sklearn.pipeline import Pipeline
from sklearn.impute import SimpleImputer
from sklearn.model_selection import GroupShuffleSplit

from config import (
    CSV_DATASET_PATH,
    FEATURE_COLUMNS,
    RANDOM_SEED
)

def create_preprocessing_pipeline() -> Pipeline:
    """
    Creates a reproducible preprocessing pipeline.
    Imputes missing/NaN values using median strategy.
    Trees are invariant to monotonic feature scaling, but imputing ensures robustness.
    """
    return Pipeline([
        ("imputer", SimpleImputer(strategy="median"))
    ])

def load_and_validate_dataset(csv_path=CSV_DATASET_PATH) -> pd.DataFrame:
    """
    Loads dataset from CSV, validates schema, and filters duplicates.
    """
    if not csv_path.exists():
        raise FileNotFoundError(f"Dataset file not found at: {csv_path}")

    df = pd.read_csv(csv_path)

    # Validate feature presence
    missing_cols = [c for c in FEATURE_COLUMNS if c not in df.columns]
    if missing_cols:
        raise ValueError(f"Dataset missing required feature columns: {missing_cols}")

    # Remove identical duplicates if any
    initial_len = len(df)
    df = df.drop_duplicates(subset=["student_id_anon", "snapshot_id"]).copy()
    if len(df) < initial_len:
        print(f"[Preprocessing] Removed {initial_len - len(df)} duplicate snapshots")

    return df

def get_grouped_train_test_split(
    df: pd.DataFrame,
    target_column: str,
    test_size: float = 0.20,
    random_state: int = RANDOM_SEED
) -> Tuple[pd.DataFrame, pd.DataFrame, pd.Series, pd.Series]:
    """
    Splits dataset into Train and Test subsets using student_id_anon grouping.
    GUARANTEES ZERO DATA LEAKAGE: All snapshots for a given student remain
    strictly isolated within either Train or Test, never in both!
    """
    # Filter out rows where target is NaN/Null
    valid_mask = df[target_column].notna()
    filtered_df = df[valid_mask].copy()

    X = filtered_df[FEATURE_COLUMNS]
    y = filtered_df[target_column].astype(int)
    groups = filtered_df["student_id_anon"]

    gss = GroupShuffleSplit(n_splits=1, test_size=test_size, random_state=random_state)
    train_idx, test_idx = next(gss.split(X, y, groups=groups))

    X_train = X.iloc[train_idx].copy()
    X_test = X.iloc[test_idx].copy()
    y_train = y.iloc[train_idx].copy()
    y_test = y.iloc[test_idx].copy()

    # Verification: Confirm set intersection of students is empty
    train_students = set(groups.iloc[train_idx])
    test_students = set(groups.iloc[test_idx])
    student_overlap = train_students.intersection(test_students)

    assert len(student_overlap) == 0, f"DATA LEAKAGE DETECTED! Overlapping students: {student_overlap}"

    print(f"[Split] Target: {target_column}")
    print(f"        Train samples: {len(X_train)} ({len(train_students)} distinct students)")
    print(f"        Test samples:  {len(X_test)} ({len(test_students)} distinct students)")
    print(f"        Train Class Balance: Positive={sum(y_train==1)}, Negative={sum(y_train==0)}")
    print(f"        Test Class Balance:  Positive={sum(y_test==1)}, Negative={sum(y_test==0)}")

    return X_train, X_test, y_train, y_test
