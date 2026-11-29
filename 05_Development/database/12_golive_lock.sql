-- 12: go-live lock. Removes the "Remove all test data" function so real data can never be wiped from the app. Safe to run twice.
drop function if exists reset_test_data(text);
