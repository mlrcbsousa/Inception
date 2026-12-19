-- https://mariadb.com/kb/en/

-- create `LOGIN` user, change password and grant privileges to wordpress database
CREATE USER IF NOT EXISTS '$MARIADB_USER_NAME'@'%' IDENTIFIED BY '$MARIADB_USER_PASS';
GRANT ALL PRIVILEGES ON $WORDPRESS_DB_NAME.* TO '$MARIADB_USER_NAME'@'%' WITH GRANT OPTION;

-- remove what mysql_install_db leaves behind, like mysql_secure_installation:
-- anonymous users (they also shadow '$MARIADB_USER_NAME'@'%' for local
-- logins) and the test database
DELETE FROM mysql.user WHERE user='';
DROP DATABASE IF EXISTS test;
DELETE FROM mysql.db WHERE db='test' OR db='test\_%';

-- set root password
UPDATE mysql.user SET password=password('$MARIADB_ROOT_PASS') WHERE user='root';

-- reset to take effect
FLUSH PRIVILEGES;