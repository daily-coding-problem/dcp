INSERT INTO leetcode.study_plans (slug, name, expected_number_of_problems) VALUES ('leetcode-75', 'LeetCode 75', 4);
INSERT INTO leetcode.study_plan_problems (study_plan_id, problem_id, category_name) SELECT s.id, p.id, 'Sample' FROM leetcode.study_plans s, leetcode.problems p;
